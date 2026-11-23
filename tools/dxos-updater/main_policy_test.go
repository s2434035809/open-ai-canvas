package main

import (
	"archive/zip"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestMainReferencePolicy(t *testing.T) {
	for _, refs := range [][2]string{{"origin/main", "upstream/main"}, {"origin/dev", "upstream/main"}, {"origin/main", "upstream/dev"}} {
		err := (dxosConfig{SourceRef: refs[0], UpstreamRef: refs[1]}).validateMainRefs()
		if (err == nil) != (refs[0] == "origin/main" && refs[1] == "upstream/main") {
			t.Fatalf("refs %v: %v", refs, err)
		}
	}
}

func TestMainTargetRejectsHistoricalOrDevSource(t *testing.T) {
	f := newTargetFixture(t)
	migrations := filepath.Join(f.work, "backend/internal/database/migrations.go")
	if err := os.MkdirAll(filepath.Dir(migrations), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(migrations, []byte(`{version: 60, name: "user_feedbacks"}`), 0644); err != nil {
		t.Fatal(err)
	}
	f.git(t, f.work, "add", "backend/internal/database/migrations.go")
	f.git(t, f.work, "-c", "commit.gpgsign=false", "commit", "-m", "main migration")
	f.push(t, "fork", "main:refs/heads/main")
	mirror := f.mirror(t)
	f.git(t, mirror, "fetch", "origin")
	m := &dxosManager{config: dxosConfig{SourceDir: mirror, SourceRef: "origin/main", UpstreamRef: "upstream/main"}}
	if err := m.validateMainTarget(context.Background(), "origin/main"); err != nil {
		t.Fatal(err)
	}
	if err := m.validateMainTarget(context.Background(), f.base); err == nil {
		t.Fatal("historical target accepted")
	}
	if err := os.WriteFile(migrations, []byte(`{version: 60, name: "design_documents"}`), 0644); err != nil {
		t.Fatal(err)
	}
	f.git(t, f.work, "add", "backend/internal/database/migrations.go")
	f.git(t, f.work, "-c", "commit.gpgsign=false", "commit", "-m", "dev migration")
	f.push(t, "fork", "main:refs/heads/main")
	f.git(t, mirror, "fetch", "origin")
	if err := m.validateMainTarget(context.Background(), "origin/main"); err == nil {
		t.Fatal("dev migration accepted")
	}
}

func TestPackageRequiresConsistentMainLineage(t *testing.T) {
	for _, tc := range []struct {
		lineage, env  string
		duplicate, ok bool
	}{
		{"main", "main", false, true}, {"dev", "main", false, false}, {"main", "dev", false, false}, {"main", "main", true, false},
	} {
		p := filepath.Join(t.TempDir(), "package.zip")
		file, err := os.Create(p)
		if err != nil {
			t.Fatal(err)
		}
		w := zip.NewWriter(file)
		for name, data := range map[string]string{
			"dxos-build-source.json": `{"commit":"abc","version":"v1.8.0"}`,
			"mcp/lineage.json":       `{"lineage":"` + tc.lineage + `"}`,
			"mcp/mcp.json":           `{"mcpServers":{"yingce-local":{"env":{"YINGCE_SOURCE_LINEAGE":"` + tc.env + `"}}}}`,
		} {
			if err := writeZipBytes(w, name, []byte(data)); err != nil {
				t.Fatal(err)
			}
		}
		if tc.duplicate {
			if err := writeZipBytes(w, "mcp/lineage.json", []byte(`{"lineage":"main"}`)); err != nil {
				t.Fatal(err)
			}
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		if err := file.Close(); err != nil {
			t.Fatal(err)
		}
		_, err = readPackageBuildSource(p)
		if (err == nil) != tc.ok {
			t.Fatalf("%+v: %v", tc, err)
		}
	}
}

func TestRunningCommitRequiresReady(t *testing.T) {
	for _, ready := range []bool{false, true} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if ready {
				_, _ = w.Write([]byte(`{"data":{"ready":true,"build":{"version":"v1.8.0","commit":"abc"}}}`))
			} else {
				_, _ = w.Write([]byte(`{"data":{"ready":false,"build":{"commit":"abc"}}}`))
			}
		}))
		m := &dxosManager{config: dxosConfig{BackendURL: s.URL}}
		commit, _, err := m.runningCommit(context.Background())
		s.Close()
		if ready && (err != nil || commit != "abc") {
			t.Fatalf("ready: %v %s", err, commit)
		}
		if !ready && err == nil {
			t.Fatal("unready backend accepted")
		}
	}
}
