package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"yingce/local-host-updater/hostupdate"
)

func TestParseAheadBehind(t *testing.T) {
	tests := []struct {
		name   string
		input  string
		ahead  int
		behind int
		ok     bool
	}{
		{name: "同步", input: "0\t0\n", ahead: 0, behind: 0, ok: true},
		{name: "仅落后", input: "0 12\n", ahead: 0, behind: 12, ok: true},
		{name: "含自有提交", input: "3\t2\n", ahead: 3, behind: 2, ok: true},
		{name: "空输出", input: "", ok: false},
		{name: "字段不足", input: "0", ok: false},
		{name: "非数字", input: "0\tnope", ok: false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			ahead, behind, err := parseAheadBehind(test.input)
			if test.ok && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !test.ok {
				if err == nil {
					t.Fatal("expected parse error")
				}
				return
			}
			if ahead != test.ahead || behind != test.behind {
				t.Fatalf("got ahead=%d behind=%d, want ahead=%d behind=%d", ahead, behind, test.ahead, test.behind)
			}
		})
	}
}

func TestJoinCommandOutputKeepsStdoutAndStderr(t *testing.T) {
	got := joinCommandOutput("构建输出\n", "npm ERR! network failure\n")
	want := "构建输出\nnpm ERR! network failure"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestSameAppVersionIgnoresDXOSBuildSuffix(t *testing.T) {
	tests := []struct {
		expected string
		actual   string
		ok       bool
	}{
		{expected: "1.7.1+1793329132", actual: "1.7.1", ok: true},
		{expected: "v1.7.3.3+1793332510", actual: "1.7.3.3", ok: true},
		{expected: "1.7.1+1793329132", actual: "1.7.3.3", ok: false},
		{expected: "1.7.1", actual: "", ok: false},
		{expected: "1.7.3+7+1793848633", actual: "v1.7.3.7", ok: true},
		{expected: "1.7.3+7+1793848633", actual: "v1.7.3.6", ok: false},
	}
	for _, test := range tests {
		if got := sameAppVersion(test.expected, test.actual); got != test.ok {
			t.Fatalf("sameAppVersion(%q, %q) = %v, want %v", test.expected, test.actual, got, test.ok)
		}
	}
}

func TestRestoreBackupToSwapsAndKeepsIsolation(t *testing.T) {
	db := makeSQLiteFixture(t)
	backup := makeBackupFixture(t, makeTarFixture(t, []tarFixture{
		{name: "open_ai_canvas.db", data: db, mode: 0o644},
		{name: "resources/", mode: 0o755, directory: true},
		{name: "resources/asset.txt", data: []byte("from-backup"), mode: 0o644},
		{name: "resources/run.sh", data: []byte("#!/bin/sh\nexit 0\n"), mode: 0o755},
	}))
	parent := t.TempDir()
	dataDir := filepath.Join(parent, "yingce-dxos")
	if err := os.Mkdir(dataDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dataDir, "current-only.txt"), []byte("keep-me"), 0o600); err != nil {
		t.Fatal(err)
	}

	manager := &dxosManager{}
	isolated, err := manager.restoreBackupTo(context.Background(), backup, dataDir)
	if err != nil {
		t.Fatalf("restoreBackupTo() error = %v", err)
	}
	if isolated == "" {
		t.Fatal("restoreBackupTo() did not return isolation path")
	}
	t.Cleanup(func() { _ = os.RemoveAll(isolated) })
	if content, err := os.ReadFile(filepath.Join(dataDir, "resources", "asset.txt")); err != nil || string(content) != "from-backup" {
		t.Fatalf("restored asset = %q, err = %v", content, err)
	}
	if content, err := os.ReadFile(filepath.Join(isolated, "current-only.txt")); err != nil || string(content) != "keep-me" {
		t.Fatalf("isolated current data = %q, err = %v", content, err)
	}
	info, err := os.Stat(filepath.Join(dataDir, "resources", "run.sh"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm()&0o111 == 0 {
		t.Fatalf("restored executable mode = %o, want executable bits", info.Mode().Perm())
	}
	if matches, _ := filepath.Glob(filepath.Join(parent, ".yingce-dxos-restore-*")); len(matches) != 0 {
		t.Fatalf("staging directories not cleaned up: %v", matches)
	}
}

func TestRestoreBackupToRejectsChecksumMismatch(t *testing.T) {
	backup := makeBackupFixture(t, makeTarFixture(t, []tarFixture{
		{name: "open_ai_canvas.db", data: makeSQLiteFixture(t), mode: 0o644},
		{name: "resources/", mode: 0o755, directory: true},
	}))
	backup.Checksum = "sha256:" + strings.Repeat("0", sha256.Size*2)
	parent := t.TempDir()
	dataDir := filepath.Join(parent, "data")
	if err := os.Mkdir(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(dataDir, "sentinel")
	if err := os.WriteFile(sentinel, []byte("unchanged"), 0o600); err != nil {
		t.Fatal(err)
	}

	manager := &dxosManager{}
	if _, err := manager.restoreBackupTo(context.Background(), backup, dataDir); err == nil || !strings.Contains(err.Error(), "SHA-256 校验失败") {
		t.Fatalf("restoreBackupTo() error = %v, want checksum failure", err)
	}
	if content, err := os.ReadFile(sentinel); err != nil || string(content) != "unchanged" {
		t.Fatalf("sentinel changed: content=%q err=%v", content, err)
	}
}

func TestRestoreBackupToKeepsOriginalWhenExtractionFails(t *testing.T) {
	backup := makeBackupFixture(t, []byte("not a tar archive"))
	parent := t.TempDir()
	dataDir := filepath.Join(parent, "data")
	if err := os.Mkdir(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(dataDir, "sentinel")
	if err := os.WriteFile(sentinel, []byte("unchanged"), 0o600); err != nil {
		t.Fatal(err)
	}

	manager := &dxosManager{}
	if _, err := manager.restoreBackupTo(context.Background(), backup, dataDir); err == nil {
		t.Fatal("restoreBackupTo() unexpectedly succeeded")
	}
	if content, err := os.ReadFile(sentinel); err != nil || string(content) != "unchanged" {
		t.Fatalf("original data changed: content=%q err=%v", content, err)
	}
	if matches, _ := filepath.Glob(filepath.Join(parent, ".data-restore-*")); len(matches) != 0 {
		t.Fatalf("staging directories not cleaned up: %v", matches)
	}
}

func TestSwapDataDirectoryRestoresOriginalWhenPromotionFails(t *testing.T) {
	parent := t.TempDir()
	dataDir := filepath.Join(parent, "data")
	if err := os.Mkdir(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(dataDir, "sentinel")
	if err := os.WriteFile(sentinel, []byte("unchanged"), 0o600); err != nil {
		t.Fatal(err)
	}

	if _, err := swapDataDirectory(dataDir, filepath.Join(parent, "missing-staging"), "backup-test"); err == nil {
		t.Fatal("swapDataDirectory() unexpectedly succeeded")
	}
	if content, err := os.ReadFile(sentinel); err != nil || string(content) != "unchanged" {
		t.Fatalf("original data changed: content=%q err=%v", content, err)
	}
	if matches, _ := filepath.Glob(filepath.Join(parent, ".data-isolated-*")); len(matches) != 0 {
		t.Fatalf("rollback left an isolation directory: %v", matches)
	}
}

type tarFixture struct {
	name      string
	data      []byte
	mode      int64
	directory bool
}

func makeSQLiteFixture(t *testing.T) []byte {
	t.Helper()
	if _, err := exec.LookPath("sqlite3"); err != nil {
		t.Skip("sqlite3 is required for restore tests")
	}
	dbPath := filepath.Join(t.TempDir(), "fixture.db")
	command := exec.Command("sqlite3", dbPath,
		"PRAGMA journal_mode=DELETE; CREATE TABLE marker(id INTEGER PRIMARY KEY, value TEXT NOT NULL); INSERT INTO marker VALUES(1, 'ok');")
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("create SQLite fixture: %v: %s", err, output)
	}
	data, err := os.ReadFile(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func makeTarFixture(t *testing.T, files []tarFixture) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := tar.NewWriter(&buffer)
	for _, file := range files {
		header := &tar.Header{
			Name: file.name,
			Mode: file.mode,
			Size: int64(len(file.data)),
		}
		if file.directory {
			header.Typeflag = tar.TypeDir
			header.Size = 0
		} else {
			header.Typeflag = tar.TypeReg
		}
		if err := writer.WriteHeader(header); err != nil {
			t.Fatal(err)
		}
		if !file.directory {
			if _, err := writer.Write(file.data); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func makeBackupFixture(t *testing.T, tarData []byte) hostupdate.Backup {
	t.Helper()
	path := filepath.Join(t.TempDir(), "backup.zip")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	archive := zip.NewWriter(file)
	if err := writeZipBytes(archive, "metadata.json", []byte(`{"format":1}`)); err != nil {
		t.Fatal(err)
	}
	entry, err := archive.CreateHeader(&zip.FileHeader{Name: "dxos-data.tar", Method: zip.Store})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write(tarData); err != nil {
		t.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data)
	return hostupdate.Backup{
		ID:       "backup-test",
		Path:     path,
		Checksum: "sha256:" + hex.EncodeToString(sum[:]),
		Size:     int64(len(data)),
	}
}
