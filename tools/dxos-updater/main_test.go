package main

import (
	"net"
	"os"
	"path/filepath"
	"testing"
)

func shortTempDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("/tmp", "dxos-updater-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func TestRemoveStaleSocketKeepsLiveListener(t *testing.T) {
	path := filepath.Join(shortTempDir(t), "updater.sock")
	listener, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()

	if err := removeStaleSocket(path); err == nil {
		t.Fatal("removeStaleSocket removed a live listener")
	}
	if _, err := os.Lstat(path); err != nil {
		t.Fatalf("live socket was removed: %v", err)
	}
}

func TestRemoveStaleSocketCleansDeadSocket(t *testing.T) {
	path := filepath.Join(shortTempDir(t), "updater.sock")
	listener, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	listener.Close()

	if err := removeStaleSocket(path); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatalf("stale socket still exists: %v", err)
	}
}

func TestRemoveOwnedSocketDoesNotDeleteReplacement(t *testing.T) {
	path := filepath.Join(t.TempDir(), "updater.sock")
	old, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer old.Close()
	if _, err := old.Write([]byte("old")); err != nil {
		t.Fatal(err)
	}
	bound, err := old.Stat()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("new"), 0o600); err != nil {
		t.Fatal(err)
	}

	removeOwnedSocket(path, bound)
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("replacement socket path was removed: %v", err)
	}
	if string(data) != "new" {
		t.Fatalf("replacement file changed: %q", data)
	}
}

func TestAcquireInstanceLockRejectsSecondOwner(t *testing.T) {
	path := filepath.Join(t.TempDir(), "updater.lock")
	first, err := acquireInstanceLock(path)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()

	second, err := acquireInstanceLock(path)
	if err == nil {
		second.Close()
		t.Fatal("second updater acquired the same instance lock")
	}
}
