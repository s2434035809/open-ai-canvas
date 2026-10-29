package gitupdate

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// fakeRunner 记录调用并按脚本返回结果，用于验证分支校验与冲突归类逻辑，
// 避免测试依赖真实远端和网络。
type fakeRunner struct {
	calls [][]string
	reply func(args []string) (string, error)
}

func (f *fakeRunner) run(_ context.Context, _ string, args ...string) (string, error) {
	f.calls = append(f.calls, args)
	if f.reply == nil {
		return "", nil
	}
	return f.reply(args)
}

func TestCheckRejectsUnexpectedBranch(t *testing.T) {
	runner := &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "rev-parse") && has(args, "--abbrev-ref"):
			return "main\n", nil
		default:
			return "", nil
		}
	}}
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = runner

	status, err := manager.Check(context.Background())
	if err == nil {
		t.Fatal("expected branch guard to reject non-dev branch")
	}
	if status.Phase != PhaseFailed {
		t.Fatalf("phase = %s, want failed", status.Phase)
	}
	if len(status.Checks) == 0 || status.Checks[0].Key != "branch" || status.Checks[0].Status != "failed" {
		t.Fatalf("unexpected checks: %+v", status.Checks)
	}
	for _, call := range runner.calls {
		if has(call, "merge") {
			t.Fatalf("merge must not run on wrong branch: %v", call)
		}
	}
}

func TestCheckReportsNoUpdateWithoutPreview(t *testing.T) {
	runner := &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-parse"):
			return "abc1234\n", nil
		case has(args, "rev-list"):
			return "0\t0\n", nil
		default:
			return "", nil
		}
	}}
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = runner

	status, err := manager.Check(context.Background())
	if err != nil {
		t.Fatalf("check failed: %v", err)
	}
	if status.Phase != PhaseNoUpdate {
		t.Fatalf("phase = %s, want no_update", status.Phase)
	}
	if status.UpdateAvailable {
		t.Fatal("updateAvailable should be false when behind is zero")
	}
	for _, call := range runner.calls {
		if has(call, "worktree") {
			t.Fatalf("preview worktree should not be created without incoming commits: %v", call)
		}
	}
}

func TestApplyRequiresReadyPreview(t *testing.T) {
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = &fakeRunner{}

	if _, err := manager.Apply(context.Background()); err == nil {
		t.Fatal("apply must refuse without a passed check")
	}
}

func TestApplyRejectsUpstreamDrift(t *testing.T) {
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.status = Status{Phase: PhaseReady, Mergeable: true, UpstreamHead: "old0000", Branch: "dev"}
	manager.git = &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "fetch"):
			return "", nil
		case has(args, "rev-list"):
			return "0\t1\n", nil
		case has(args, "rev-parse") && has(args, "upstream/main"):
			return "new0000\n", nil
		case has(args, "rev-parse"):
			return "dev1234\n", nil
		default:
			return "", nil
		}
	}}

	if _, err := manager.Apply(context.Background()); err == nil {
		t.Fatal("apply must refuse when upstream moved after check")
	}
	for _, call := range manager.git.(*fakeRunner).calls {
		if has(call, "merge") && !has(call, "--abort") {
			t.Fatalf("merge must not run on drifted upstream: %v", call)
		}
	}
}

func TestMergeFailureAbortsWorkingTree(t *testing.T) {
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.status = Status{Phase: PhaseReady, Mergeable: true, UpstreamHead: "same000", Branch: "dev"}
	manager.git = &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "merge") && has(args, "--abort"):
			return "", nil
		case has(args, "merge"):
			return "", errors.New("CONFLICT (content): Merge conflict in backend/x.go")
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-list"):
			return "0\t1\n", nil
		case has(args, "rev-parse"):
			return "same000\n", nil
		default:
			return "", nil
		}
	}}

	status, err := manager.Apply(context.Background())
	if err == nil {
		t.Fatal("expected merge error")
	}
	if status.Phase != PhaseFailed {
		t.Fatalf("phase = %s, want failed", status.Phase)
	}
	if !strings.Contains(status.Error, "CONFLICT") {
		t.Fatalf("error should surface git conflict, got %q", status.Error)
	}
	aborted := false
	for _, call := range manager.git.(*fakeRunner).calls {
		if has(call, "merge") && has(call, "--abort") {
			aborted = true
		}
	}
	if !aborted {
		t.Fatal("merge failure must abort to restore working tree")
	}
}

// 预演在干净 worktree 里跑，看不到主工作区的未提交改动；这里保证
// 「脏文件撞上上游改动」在 Check 阶段就被判为阻塞，而不是留到 Apply 才失败。
func TestCheckBlocksDirtyFileTouchedByUpstream(t *testing.T) {
	runner := &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-list"):
			return "0\t3\n", nil
		case has(args, "diff") && has(args, "--name-only") && isUpstreamDiff(args):
			return "web/src/pages/create/index.tsx\x00", nil
		case has(args, "diff") && has(args, "--name-only"):
			return "web/src/pages/create/index.tsx\x00", nil
		case has(args, "rev-parse"):
			return "abc1234\n", nil
		case has(args, "log"):
			return "abc123\x1ffix\x1fAlice\x1f2026-10-20T12:00:00+08:00\n", nil
		default:
			return "", nil
		}
	}}
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = runner

	status, err := manager.Check(context.Background())
	if err != nil {
		t.Fatalf("check should not hard-fail: %v", err)
	}
	if status.Phase != PhaseBlocked {
		t.Fatalf("phase = %s, want blocked", status.Phase)
	}
	if status.Mergeable {
		t.Fatal("mergeable must be false when dirty files collide with upstream")
	}
	found := false
	for _, check := range status.Checks {
		if check.Key == "working-tree" && check.Status == "failed" && check.Blocking {
			found = true
			if !strings.Contains(check.Detail, "create/index.tsx") {
				t.Fatalf("detail should name the file, got %q", check.Detail)
			}
		}
	}
	if !found {
		t.Fatalf("expected blocking working-tree check, got %+v", status.Checks)
	}
	for _, call := range runner.calls {
		if has(call, "worktree") {
			t.Fatalf("preview must not run once dirty files are blocked: %v", call)
		}
	}
}

// 脏文件与上游改动不重叠时不能误伤：正常的未提交改动仍应允许预演。
func TestCheckAllowsDirtyFilesUpstreamDoesNotTouch(t *testing.T) {
	runner := &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-list"):
			return "0\t3\n", nil
		case has(args, "diff") && has(args, "--name-only") && isUpstreamDiff(args):
			return "backend/internal/app/cloud_agent.go\x00", nil
		case has(args, "diff") && has(args, "--name-only"):
			return "docs/notes.md\x00", nil
		case has(args, "worktree"):
			// 预演 worktree 由 fake 假造，补出验证所需的 backend 目录。
			for _, value := range args {
				if !strings.Contains(value, "gitupdate-preview-") {
					continue
				}
				// 预演目录里放一个最小可编译的 Go 模块，让 runVerification 真实跑通。
				backendDir := filepath.Join(value, "backend")
				if err := os.MkdirAll(backendDir, 0o755); err != nil {
					t.Fatalf("create fake backend dir: %v", err)
				}
				if err := os.WriteFile(filepath.Join(backendDir, "go.mod"), []byte("module preview\n\ngo 1.21\n"), 0o644); err != nil {
					t.Fatalf("write fake go.mod: %v", err)
				}
				if err := os.WriteFile(filepath.Join(backendDir, "main.go"), []byte("package main\n\nfunc main() {}\n"), 0o644); err != nil {
					t.Fatalf("write fake main.go: %v", err)
				}
				break
			}
			return "", nil
		case has(args, "rev-parse"):
			return "abc1234\n", nil
		case has(args, "log"):
			return "abc123\x1ffix\x1fAlice\x1f2026-10-20T12:00:00+08:00\n", nil
		default:
			return "", nil
		}
	}}
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = runner

	status, err := manager.Check(context.Background())
	if err != nil {
		t.Fatalf("check failed: %v", err)
	}
	for _, check := range status.Checks {
		if check.Key == "working-tree" && check.Status == "failed" {
			t.Fatalf("unrelated dirty file must not block: %+v", check)
		}
	}
	if status.Phase == PhaseBlocked {
		t.Fatalf("unrelated dirty file must not block, checks=%+v", status.Checks)
	}
}

// Apply 必须在 merge 前再挡一次，避免检查后被改脏的工作区去做注定失败的合并。
func TestApplyBlocksWhenWorkingTreeBecameDirty(t *testing.T) {
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.status = Status{Phase: PhaseReady, Mergeable: true, UpstreamHead: "same000", Branch: "dev"}
	manager.git = &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-list"):
			return "0\t1\n", nil
		case has(args, "status") && has(args, "--porcelain"):
			return " M backend/internal/app/cloud_agent.go\n", nil
		case has(args, "ls-files"):
			return "", nil
		case has(args, "diff") && has(args, "--name-only") && isUpstreamDiff(args):
			return "backend/internal/app/cloud_agent.go\x00", nil
		// 主工作区的未提交改动：pendingLocalPaths 用它判断哪些本地文件待处理。
		case has(args, "diff") && has(args, "--name-only"):
			return "backend/internal/app/cloud_agent.go\x00", nil
		case has(args, "rev-parse"):
			return "same000\n", nil
		default:
			return "", nil
		}
	}}

	_, err := manager.Apply(context.Background())
	if err == nil {
		t.Fatal("apply must refuse when working tree became dirty")
	}
	if !strings.Contains(err.Error(), "cloud_agent.go") {
		t.Fatalf("error should name the file, got %q", err.Error())
	}
	for _, call := range manager.git.(*fakeRunner).calls {
		if has(call, "merge") {
			t.Fatalf("merge must not run when working tree is dirty: %v", call)
		}
	}
}

// 上一次合并没收尾时，git 会拒绝任何新合并；必须在检查阶段说清楚，
// 否则页面只会反复显示「合并失败」，用户不知道要先收尾。
func TestCheckBlocksUnfinishedMerge(t *testing.T) {
	runner := &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "rev-parse") && has(args, "--verify") && has(args, "MERGE_HEAD"):
			return "0123456789abcdef0123456789abcdef01234567\n", nil
		case has(args, "diff") && has(args, "--diff-filter=U"):
			return "backend/internal/app/cloud_agent.go\x00", nil
		case has(args, "rev-list"):
			return "0\t3\n", nil
		case has(args, "rev-parse"):
			return "abc1234\n", nil
		default:
			return "", nil
		}
	}}
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.git = runner

	status, err := manager.Check(context.Background())
	if err == nil {
		t.Fatal("check must report the unfinished merge")
	}
	if status.Phase != PhaseFailed {
		t.Fatalf("phase = %s, want failed", status.Phase)
	}
	found := false
	for _, check := range status.Checks {
		if check.Key == "merge-state" && check.Status == "failed" && check.Blocking {
			found = true
			if !strings.Contains(check.Detail, "cloud_agent.go") {
				t.Fatalf("detail should name unmerged files, got %q", check.Detail)
			}
			if !strings.Contains(check.Detail, "merge --abort") {
				t.Fatalf("detail should tell the user how to recover, got %q", check.Detail)
			}
		}
	}
	if !found {
		t.Fatalf("expected blocking merge-state check, got %+v", status.Checks)
	}
	for _, call := range runner.calls {
		if has(call, "worktree") {
			t.Fatalf("preview must not run while a merge is unfinished: %v", call)
		}
	}
}

// 只有完整提交哈希才算「合并进行中」，避免把空输出或分支名误判为阻塞。
func TestIsFullCommitID(t *testing.T) {
	cases := map[string]bool{
		"":        false,
		"same000": false,
		"dev":     false,
		"0123456789abcdef0123456789abcdef0123456":      false,
		"0123456789abcdef0123456789abcdef01234567":     true,
		"  0123456789abcdef0123456789abcdef01234567\n": true,
	}
	for value, want := range cases {
		if got := isFullCommitID(value); got != want {
			t.Fatalf("isFullCommitID(%q) = %v, want %v", value, got, want)
		}
	}
}

// 真实合并失败时必须把冲突文件带回给前端，而不是只丢一句 git 错误。
func TestMergeFailureReportsConflictFiles(t *testing.T) {
	manager := NewManager(Config{RepoDir: "/repo", Branch: "dev"})
	manager.status = Status{Phase: PhaseReady, Mergeable: true, UpstreamHead: "same000", Branch: "dev"}
	manager.git = &fakeRunner{reply: func(args []string) (string, error) {
		switch {
		case has(args, "merge") && has(args, "--abort"):
			return "", nil
		case has(args, "merge"):
			return "", errors.New("CONFLICT (content): Merge conflict in backend/x.go")
		case has(args, "diff") && has(args, "--diff-filter=U"):
			return "backend/x.go\x00", nil
		case has(args, "--abbrev-ref"):
			return "dev\n", nil
		case has(args, "status") && has(args, "--porcelain"):
			return "", nil
		case has(args, "ls-files"):
			return "", nil
		case has(args, "rev-list"):
			return "0\t1\n", nil
		case has(args, "rev-parse"):
			return "same000\n", nil
		default:
			return "", nil
		}
	}}

	status, err := manager.Apply(context.Background())
	if err == nil {
		t.Fatal("expected merge error")
	}
	if len(status.Merge.ConflictFiles) != 1 || status.Merge.ConflictFiles[0] != "backend/x.go" {
		t.Fatalf("conflict files must survive abort, got %+v", status.Merge.ConflictFiles)
	}
	if status.Mergeable {
		t.Fatal("mergeable must be false after a failed merge")
	}
}

// git -z 输出按 NUL 切分，中文/空格/引号路径必须原样保留。
func TestSplitNulKeepsPathsIntact(t *testing.T) {
	got := splitNul("web/src/a.tsx\x00docs/中文 目录/b.md\x00")
	want := []string{"web/src/a.tsx", "docs/中文 目录/b.md"}
	if len(got) != len(want) {
		t.Fatalf("got %d paths, want %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("path[%d] = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestParseCommits(t *testing.T) {
	raw := "abc123\x1ffix: 修复\x1fAlice\x1f2026-10-20T12:00:00+08:00\n"
	commits := parseCommits(raw)
	if len(commits) != 1 || commits[0].Hash != "abc123" || commits[0].Subject != "fix: 修复" {
		t.Fatalf("unexpected commits: %+v", commits)
	}
}

// isUpstreamDiff 识别「HEAD...upstream/main」这类跨分支比较，用来和
// 本地未提交 diff 区分开。
func isUpstreamDiff(args []string) bool {
	for _, value := range args {
		if strings.HasPrefix(value, "HEAD...") {
			return true
		}
	}
	return false
}

func lastArg(args []string) string {
	if len(args) == 0 {
		return ""
	}
	return args[len(args)-1]
}

func has(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}
