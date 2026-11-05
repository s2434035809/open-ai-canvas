package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestResolveTargetFastForwardsForkMain(t *testing.T) {
	fixture := newTargetFixture(t)
	fixture.commit(t, "main", "v1.0.1", "upstream only")
	fixture.push(t, "upstream", "main:refs/heads/main")
	mirror := fixture.mirror(t)

	manager := &dxosManager{config: dxosConfig{
		SourceDir:       mirror,
		SourceRef:       "origin/main",
		UpstreamRef:     "upstream/main",
		AutoFastForward: true,
	}}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	release, commit, err := manager.resolveTarget(ctx)
	if err != nil {
		t.Fatalf("resolveTarget() error = %v", err)
	}
	if release.Version != "v1.0.1-"+short(commit) {
		t.Fatalf("release.Version = %q, commit = %q", release.Version, commit)
	}
	if !strings.Contains(release.Body, "自动同步") {
		t.Fatalf("release.Body does not mention automatic sync: %q", release.Body)
	}
	if got := fixture.revParse(t, "fork", "refs/heads/main"); got != commit {
		t.Fatalf("fork main = %q, want %q", got, commit)
	}
	if len(manager.status.Operation.Logs) != 1 || !strings.Contains(manager.status.Operation.Logs[0].Message, "自动快进") {
		t.Fatalf("fast-forward log = %#v", manager.status.Operation.Logs)
	}
}

func TestResolveTargetBuildsForkCommitsWithoutFastForward(t *testing.T) {
	fixture := newTargetFixture(t)
	fixture.commitOnBranch(t, "fork-change", "v1.0.1-fork", "fork only")
	fixture.push(t, "fork", "fork-change:refs/heads/main")
	forkCommit := fixture.revParse(t, "work", "fork-change")

	fixture.commitOnBranch(t, "upstream-change", "v1.0.1-upstream", "upstream only")
	fixture.push(t, "upstream", "upstream-change:refs/heads/main")
	mirror := fixture.mirror(t)

	manager := &dxosManager{config: dxosConfig{
		SourceDir:       mirror,
		SourceRef:       "origin/main",
		UpstreamRef:     "upstream/main",
		AutoFastForward: true,
	}}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	release, commit, err := manager.resolveTarget(ctx)
	if err != nil {
		t.Fatalf("resolveTarget() error = %v", err)
	}
	if commit != forkCommit {
		t.Fatalf("resolveTarget() commit = %q, want fork commit %q", commit, forkCommit)
	}
	if release.Version != "v1.0.1-fork-"+short(forkCommit) {
		t.Fatalf("release.Version = %q, want fork build", release.Version)
	}
	if !strings.Contains(release.Body, "fork 自有 1 个提交") || strings.Contains(release.Body, "自动同步") {
		t.Fatalf("release.Body should describe fork commits without auto sync: %q", release.Body)
	}
	if got := fixture.revParse(t, "fork", "refs/heads/main"); got != forkCommit {
		t.Fatalf("fork main changed to %q, want %q", got, forkCommit)
	}
}

func TestAdapterFingerprintMatchesPythonBuilder(t *testing.T) {
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("python3 is required to compare the adapter fingerprint")
	}
	appDir := filepath.Join("..", "..", "dxos-app")
	if _, err := os.Stat(filepath.Join(appDir, "build.py")); err != nil {
		t.Skipf("dxos-app is not available: %v", err)
	}
	script := `
import importlib.util, pathlib, sys
sys.dont_write_bytecode = True
app = pathlib.Path(sys.argv[1])
spec = importlib.util.spec_from_file_location("dxos_build_probe", app / "build.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(module.adapter_sha256())
`
	command := exec.Command(python, "-c", script, appDir)
	command.Env = append(os.Environ(), "PYTHONDONTWRITEBYTECODE=1")
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("python adapter_sha256() failed: %v\n%s", err, output)
	}
	want := strings.TrimSpace(string(output))
	got, err := adapterFingerprint(appDir)
	if err != nil {
		t.Fatalf("adapterFingerprint() error = %v", err)
	}
	if got != want {
		t.Fatalf("adapterFingerprint() = %s, python adapter_sha256() = %s", got, want)
	}
}

type targetFixture struct {
	root     string
	work     string
	fork     string
	upstream string
	base     string
}

func newTargetFixture(t *testing.T) *targetFixture {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is required for target resolution tests")
	}
	root := t.TempDir()
	fixture := &targetFixture{
		root:     root,
		work:     filepath.Join(root, "work"),
		fork:     filepath.Join(root, "fork.git"),
		upstream: filepath.Join(root, "upstream.git"),
	}
	fixture.git(t, "", "init", "--bare", fixture.fork)
	fixture.git(t, "", "init", "--bare", fixture.upstream)
	fixture.git(t, "", "init", "-b", "main", fixture.work)
	fixture.git(t, fixture.work, "config", "user.name", "Updater Test")
	fixture.git(t, fixture.work, "config", "user.email", "updater-test@example.com")
	fixture.commit(t, "main", "v1.0.0", "base")
	fixture.base = fixture.revParse(t, "work", "main")
	fixture.git(t, fixture.work, "remote", "add", "fork", "file://"+fixture.fork)
	fixture.git(t, fixture.work, "remote", "add", "upstream", "file://"+fixture.upstream)
	fixture.push(t, "fork", "main:refs/heads/main")
	fixture.push(t, "upstream", "main:refs/heads/main")
	return fixture
}

func (f *targetFixture) commit(t *testing.T, branch, version, message string) string {
	t.Helper()
	f.git(t, f.work, "checkout", "-B", branch)
	if err := os.WriteFile(filepath.Join(f.work, "VERSION"), []byte(version+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	f.git(t, f.work, "add", "VERSION")
	f.git(t, f.work, "-c", "commit.gpgsign=false", "commit", "-m", message)
	return f.revParse(t, "work", "HEAD")
}

func (f *targetFixture) commitOnBranch(t *testing.T, branch, version, message string) string {
	t.Helper()
	f.git(t, f.work, "checkout", "-b", branch, f.base)
	return f.commit(t, branch, version, message)
}

func (f *targetFixture) push(t *testing.T, remote, refspec string) {
	t.Helper()
	f.git(t, f.work, "push", remote, refspec)
}

func (f *targetFixture) mirror(t *testing.T) string {
	t.Helper()
	mirror := filepath.Join(f.root, "mirror.git")
	f.git(t, "", "init", "--bare", mirror)
	f.git(t, mirror, "remote", "add", "origin", "file://"+f.fork)
	f.git(t, mirror, "remote", "add", "upstream", "file://"+f.upstream)
	f.git(t, mirror, "config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main")
	f.git(t, mirror, "config", "remote.upstream.fetch", "+refs/heads/main:refs/remotes/upstream/main")
	return mirror
}

func (f *targetFixture) revParse(t *testing.T, repo, ref string) string {
	t.Helper()
	dir := f.work
	switch repo {
	case "fork":
		dir = f.fork
	case "upstream":
		dir = f.upstream
	}
	return f.git(t, dir, "rev-parse", ref)
}

func (f *targetFixture) git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	command := exec.Command("git", args...)
	command.Dir = dir
	command.Env = append(os.Environ(),
		"GIT_TERMINAL_PROMPT=0",
		"GIT_CONFIG_NOSYSTEM=1",
	)
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("git %s: %v\n%s", strings.Join(args, " "), err, output)
	}
	return strings.TrimSpace(string(output))
}
