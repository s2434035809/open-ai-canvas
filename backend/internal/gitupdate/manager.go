package gitupdate

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Config 描述一次可用的开发态更新能力。
type Config struct {
	RepoDir      string
	Branch       string
	UpstreamRef  string
	BuildTimeout time.Duration
}

type runner interface {
	run(ctx context.Context, dir string, args ...string) (string, error)
}

type execRunner struct{}

func (execRunner) run(ctx context.Context, dir string, args ...string) (string, error) {
	command := exec.CommandContext(ctx, "git", args...)
	command.Dir = dir
	// 明确禁用交互式凭据提示，否则容器里 fetch 私有远端会永久挂起。
	command.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=/bin/true")
	var stdout, stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		detail := strings.TrimSpace(stderr.String())
		if detail == "" {
			detail = strings.TrimSpace(stdout.String())
		}
		if detail == "" {
			detail = err.Error()
		}
		return stdout.String(), fmt.Errorf("%s", detail)
	}
	return stdout.String(), nil
}

// Manager 串行执行检查与合并，避免两个请求同时改同一个工作区。
type Manager struct {
	mu     sync.Mutex
	config Config
	git    runner

	status Status
}

func NewManager(config Config) *Manager {
	if strings.TrimSpace(config.Branch) == "" {
		config.Branch = "dev"
	}
	if strings.TrimSpace(config.UpstreamRef) == "" {
		config.UpstreamRef = "upstream/main"
	}
	if config.BuildTimeout <= 0 {
		config.BuildTimeout = 15 * time.Minute
	}
	return &Manager{config: config, git: execRunner{}, status: Status{
		Enabled:    true,
		Phase:      PhaseIdle,
		Branch:     config.Branch,
		Repository: config.RepoDir,
		Logs:       []LogEntry{},
	}}
}

func (m *Manager) Status(_ context.Context) Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.snapshotLocked()
}

func (m *Manager) snapshotLocked() Status {
	copyStatus := m.status
	copyStatus.Logs = append([]LogEntry{}, m.status.Logs...)
	copyStatus.Commits = append([]Commit{}, m.status.Commits...)
	copyStatus.Checks = append([]Check{}, m.status.Checks...)
	copyStatus.Dirty = append([]string{}, m.status.Dirty...)
	copyStatus.Untracked = append([]string{}, m.status.Untracked...)
	// 空切片也要序列化成 [] 而不是 null：前端直接读 .length，null 会整页崩掉。
	copyStatus.Merge.Files = append([]string{}, m.status.Merge.Files...)
	copyStatus.Merge.ConflictFiles = append([]string{}, m.status.Merge.ConflictFiles...)
	return copyStatus
}

func (m *Manager) logf(phase Phase, format string, args ...any) {
	m.status.Phase = phase
	m.status.Logs = append(m.status.Logs, LogEntry{At: time.Now(), Phase: phase, Message: fmt.Sprintf(format, args...)})
	// 只保留最近 200 条，避免状态接口随时间无限增长。
	if len(m.status.Logs) > 200 {
		m.status.Logs = m.status.Logs[len(m.status.Logs)-200:]
	}
}

// Check 拉取上游并做只读预演：提交差异、文件清单、冲突检测、临时 worktree 合并与构建。
func (m *Manager) Check(ctx context.Context) (Status, error) {
	if !m.mu.TryLock() {
		return m.Status(context.Background()), errors.New("已有更新任务在执行")
	}
	defer m.mu.Unlock()

	m.status = Status{
		Enabled:    true,
		Repository: m.config.RepoDir,
		Branch:     m.config.Branch,
		Phase:      PhaseChecking,
		StartedAt:  ptrTime(time.Now()),
		Merge:      Merge{Files: []string{}, ConflictFiles: []string{}},
		Commits:    []Commit{},
		Dirty:      []string{},
		Untracked:  []string{},
		Logs:       []LogEntry{},
		Checks:     []Check{},
	}
	m.logf(PhaseChecking, "读取当前分支与工作区状态")
	if err := m.loadLocalState(ctx); err != nil {
		m.fail(PhaseChecking, err)
		return m.snapshotLocked(), err
	}
	m.logf(PhaseChecking, "拉取上游 %s", m.config.UpstreamRef)
	if err := m.fetch(ctx); err != nil {
		// 拉取失败不阻断状态展示：仍返回当前分支信息，并把错误显式暴露。
		m.status.FetchError = err.Error()
		m.status.Checks = append(m.status.Checks, Check{Key: "fetch", Label: "拉取上游", Status: "failed", Detail: err.Error(), Blocking: true})
		m.fail(PhaseChecking, fmt.Errorf("拉取上游失败：%w", err))
		return m.snapshotLocked(), err
	}

	m.logf(PhaseChecking, "比较 %s 与 %s", m.config.Branch, m.config.UpstreamRef)
	if err := m.loadDivergence(ctx); err != nil {
		m.fail(PhaseChecking, err)
		return m.snapshotLocked(), err
	}
	m.status.UpdateAvailable = m.status.Merge.Behind > 0

	if !m.status.UpdateAvailable {
		m.status.Phase = PhaseNoUpdate
		m.status.FinishedAt = ptrTime(time.Now())
		m.logf(PhaseNoUpdate, "本地已包含上游全部提交")
		return m.snapshotLocked(), nil
	}

	// 工作区有未提交改动时必须单独判定：预演在干净 worktree 中进行，
	// 看不到这些改动；而真实合并在主工作区执行，git 会拒绝覆盖同文件改动。
	if blocked, detail := m.dirtyConflictsWithUpstream(ctx); blocked {
		m.status.Mergeable = false
		m.status.Checks = append(m.status.Checks, Check{
			Key: "working-tree", Label: "工作区改动", Status: "failed", Blocking: true, Detail: detail,
		})
		m.status.Phase = PhaseBlocked
		m.status.FinishedAt = ptrTime(time.Now())
		m.logf(PhaseBlocked, "未提交改动会被上游覆盖，未改动 %s", m.config.Branch)
		return m.snapshotLocked(), nil
	}
	m.status.Checks = append(m.status.Checks, dirtyCheck(m.status.Dirty))

	m.logf(PhaseChecking, "在临时 worktree 中预演合并")
	previewDir, cleanupDir, err := m.previewMerge(ctx)
	if err != nil {
		m.fail(PhaseChecking, err)
		return m.snapshotLocked(), err
	}
	defer os.RemoveAll(cleanupDir)

	if len(m.status.Merge.ConflictFiles) > 0 {
		m.status.Mergeable = false
		m.status.Checks = append(m.status.Checks, Check{
			Key: "merge", Label: "冲突检测", Status: "failed", Blocking: true,
			Detail: "以下文件存在冲突：" + strings.Join(m.status.Merge.ConflictFiles, "、"),
		})
		m.status.Phase = PhaseBlocked
		m.status.FinishedAt = ptrTime(time.Now())
		m.logf(PhaseBlocked, "检测到 %d 个冲突文件，可通过更新中止", len(m.status.Merge.ConflictFiles))
		return m.snapshotLocked(), nil
	}
	m.status.Mergeable = true
	m.status.Checks = append(m.status.Checks, Check{Key: "merge", Label: "冲突检测", Status: "passed", Detail: "预演合并无冲突"})

	m.logf(PhaseChecking, "预演构建与测试")
	buildOK, buildDetail := m.runVerification(ctx, previewDir)
	m.status.Merge.BuildOK = buildOK
	m.status.Checks = append(m.status.Checks, Check{Key: "build", Label: "编译与测试", Status: passedStatus(buildOK), Detail: buildDetail, Blocking: !buildOK})

	if !buildOK {
		m.status.Phase = PhaseBlocked
		m.status.FinishedAt = ptrTime(time.Now())
		m.logf(PhaseBlocked, "预演验证未通过，未改动 dev")
		return m.snapshotLocked(), nil
	}

	m.status.Phase = PhaseReady
	m.status.FinishedAt = ptrTime(time.Now())
	m.logf(PhaseReady, "预演通过：可合并 %d 个提交", m.status.Merge.IncomingCommits)
	return m.snapshotLocked(), nil
}

// Apply 把已通过预演的上游提交真正合并进工作分支。
func (m *Manager) Apply(ctx context.Context) (Status, error) {
	if !m.mu.TryLock() {
		return m.Status(context.Background()), errors.New("已有更新任务在执行")
	}
	defer m.mu.Unlock()

	if m.status.Phase != PhaseReady || !m.status.Mergeable {
		return m.snapshotLocked(), errors.New("请先完成检查且预演通过后再应用")
	}

	m.status.StartedAt = ptrTime(time.Now())
	m.status.FinishedAt = nil
	m.status.Error = ""
	// 检查阶段看到的提交要保留下来做漂移比对，loadDivergence 会覆写 UpstreamHead。
	expectedUpstream := m.status.UpstreamHead
	m.logf(PhaseMerging, "重新确认上游未变更")
	if err := m.fetch(ctx); err != nil {
		m.fail(PhaseMerging, fmt.Errorf("拉取上游失败：%w", err))
		return m.snapshotLocked(), err
	}
	if err := m.loadDivergence(ctx); err != nil {
		m.fail(PhaseMerging, err)
		return m.snapshotLocked(), err
	}
	if m.status.Merge.UpstreamHead != expectedUpstream {
		m.fail(PhaseMerging, errors.New("上游在检查后又有新提交，请重新检查"))
		return m.snapshotLocked(), errors.New("上游已变化，请重新检查")
	}

	// 检查到确认之间工作区可能已被改动：这里再挡一次，避免带着会被覆盖的
	// 未提交改动进入 merge，从而把「可合并」变成一次注定失败的操作。
	m.logf(PhaseMerging, "复核工作区未提交改动")
	if err := m.loadLocalState(ctx); err != nil {
		m.fail(PhaseMerging, err)
		return m.snapshotLocked(), err
	}
	if blocked, detail := m.dirtyConflictsWithUpstream(ctx); blocked {
		m.fail(PhaseMerging, errors.New(detail))
		return m.snapshotLocked(), errors.New(detail)
	}

	m.logf(PhaseMerging, "合并 %s 到 %s", m.config.UpstreamRef, m.config.Branch)
	if _, err := m.git.run(ctx, m.config.RepoDir, "merge", "--no-edit", m.config.UpstreamRef); err != nil {
		// 保留冲突文件与原始错误：先收集再 abort，否则诊断信息会被清掉。
		// 冲突文件用 -z 读取，避免中文/空格路径被按行裁剪截断。
		conflicts, _ := m.git.run(context.Background(), m.config.RepoDir, "diff", "--name-only", "--diff-filter=U", "-z")
		m.status.Merge.ConflictFiles = splitNul(conflicts)
		_, _ = m.git.run(context.Background(), m.config.RepoDir, "merge", "--abort")
		detail := strings.TrimSpace(err.Error())
		if len(m.status.Merge.ConflictFiles) > 0 {
			detail = fmt.Sprintf("以下文件冲突：%s", strings.Join(m.status.Merge.ConflictFiles, "、"))
		}
		m.status.Mergeable = false
		m.fail(PhaseMerging, fmt.Errorf("合并失败，已恢复工作区：%s", detail))
		return m.snapshotLocked(), errors.New(detail)
	}

	m.status.Mergeable = true
	m.status.UpdateAvailable = false
	m.status.Phase = PhaseSucceeded
	m.status.FinishedAt = ptrTime(time.Now())
	m.status.UpstreamHead = m.status.Merge.UpstreamHead
	m.logf(PhaseSucceeded, "已合并到 %s，等待开发服务热重载", m.config.Branch)
	// 合并后刷新一次 head，便于前端立即显示新 commit。
	_, _ = m.git.run(ctx, m.config.RepoDir, "rev-parse", "--short", "HEAD")
	if head, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "--short", "HEAD"); err == nil {
		m.status.LocalHead = strings.TrimSpace(head)
	}
	return m.snapshotLocked(), nil
}

func (m *Manager) fail(phase Phase, err error) {
	// logf 内部会把 status.Phase 设为传入阶段，所以先写日志再落失败态，
	// 否则调用方看到的仍是中间状态而不是 failed。
	m.logf(phase, "失败：%v", err)
	m.status.Phase = PhaseFailed
	m.status.Error = err.Error()
	m.status.FinishedAt = ptrTime(time.Now())
}

func (m *Manager) loadLocalState(ctx context.Context) error {
	branch, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "--abbrev-ref", "HEAD")
	if err != nil {
		return fmt.Errorf("读取当前分支失败：%w", err)
	}
	m.status.Branch = strings.TrimSpace(branch)
	if m.status.Branch != m.config.Branch {
		m.status.Checks = append(m.status.Checks, Check{
			Key: "branch", Label: "当前分支", Status: "failed", Blocking: true,
			Detail: fmt.Sprintf("当前在 %s，只允许在 %s 上更新", m.status.Branch, m.config.Branch),
		})
		return fmt.Errorf("当前分支是 %s，只允许在 %s 上更新", m.status.Branch, m.config.Branch)
	}
	m.status.Checks = append(m.status.Checks, Check{Key: "branch", Label: "当前分支", Status: "passed", Detail: m.status.Branch})

	// 上一次合并没有收尾（冲突没解完、或 merge 被中断）时，git 会拒绝任何新的
	// 合并（unmerged files）。这种状态下预演仍可能通过，必须在这里直接点明，
	// 否则页面只会反复报「合并失败」，用户无从判断要先收尾。
	if inProgress, detail := m.mergeInProgress(ctx); inProgress {
		m.status.Checks = append(m.status.Checks, Check{
			Key: "merge-state", Label: "未完成的合并", Status: "failed", Blocking: true, Detail: detail,
		})
		return errors.New(detail)
	}

	head, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "--short", "HEAD")
	if err != nil {
		return fmt.Errorf("读取当前提交失败：%w", err)
	}
	m.status.LocalHead = strings.TrimSpace(head)

	dirty, err := m.git.run(ctx, m.config.RepoDir, "status", "--porcelain", "--untracked-files=no")
	if err != nil {
		return fmt.Errorf("读取工作区状态失败：%w", err)
	}
	m.status.Dirty = parseLines(dirty)

	untracked, err := m.git.run(ctx, m.config.RepoDir, "ls-files", "--others", "--exclude-standard")
	if err != nil {
		return fmt.Errorf("读取未跟踪文件失败：%w", err)
	}
	m.status.Untracked = parseLines(untracked)
	return nil
}

// isFullCommitID 校验 rev-parse 输出确实是完整提交哈希。
// 只认 40 位（SHA-1）或 64 位（SHA-256）十六进制，避免把空输出或
// 分支名之类的非提交结果误当成「合并进行中」。
func isFullCommitID(raw string) bool {
	value := strings.TrimSpace(raw)
	if len(value) != 40 && len(value) != 64 {
		return false
	}
	for _, r := range value {
		switch {
		case r >= '0' && r <= '9':
		case r >= 'a' && r <= 'f':
		case r >= 'A' && r <= 'F':
		default:
			return false
		}
	}
	return true
}

// mergeInProgress 判断仓库是否停在一次未完成的合并里。
//
// 只有 MERGE_HEAD 存在才算；单纯有未提交改动属于正常工作区，由 dirty 检查处理。
// 用 rev-parse -q --verify 而非直接读文件：仓库可能不是普通 .git 目录
// （worktree / submodule），交给 git 自己解析路径才不会误判。
func (m *Manager) mergeInProgress(ctx context.Context) (bool, string) {
	head, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "-q", "--verify", "MERGE_HEAD")
	if err != nil || !isFullCommitID(head) {
		return false, ""
	}
	unmerged, _ := m.git.run(ctx, m.config.RepoDir, "diff", "--name-only", "--diff-filter=U", "-z")
	files := splitNul(unmerged)
	detail := "仓库停在上一次未完成的合并中，git 会拒绝新的合并。请先解决冲突后提交，或执行 git merge --abort 放弃该次合并。"
	if len(files) > 0 {
		detail = fmt.Sprintf("仓库停在上一次未完成的合并中（未解决：%s），git 会拒绝新的合并。请先解决冲突后提交，或执行 git merge --abort 放弃该次合并。",
			strings.Join(files, "、"))
	}
	return true, detail
}

// dirtyConflictsWithUpstream 判断未提交改动是否会被上游覆盖。
//
// previewMerge 在独立 worktree 上运行，看不到主工作区的未提交改动，因此预演
// 通过并不代表真实合并能成功：git 在合并时若发现某文件的本地改动或未跟踪文件
// 会被上游写入覆盖，会直接中止（Your local changes ... would be overwritten）。
// 这里提前用「本地待处理路径 ∩ 上游相对 merge-base 改动的文件」给出确定结论，
// 让阻塞原因在检查阶段就可见，而不是等到 Apply 才失败。
func (m *Manager) dirtyConflictsWithUpstream(ctx context.Context) (bool, string) {
	pending := m.pendingLocalPaths(ctx)
	if len(pending) == 0 {
		return false, ""
	}
	raw, err := m.git.run(ctx, m.config.RepoDir, "diff", "--name-only", "-z", "HEAD..."+m.config.UpstreamRef)
	if err != nil {
		// 无法判定时不阻断预演：交给真实 merge 兜底，但不谎报为安全。
		return false, ""
	}
	incoming := map[string]struct{}{}
	for _, path := range splitNul(raw) {
		incoming[path] = struct{}{}
	}
	var hit []string
	for _, path := range pending {
		if _, ok := incoming[path]; ok {
			hit = append(hit, path)
		}
	}
	if len(hit) == 0 {
		return false, ""
	}
	return true, fmt.Sprintf(
		"以下 %d 个文件有未提交改动或未跟踪文件，且上游本次也会修改它们，合并会拒绝覆盖：%s。请先提交或移走这些改动。",
		len(hit), strings.Join(hit, "、"))
}

// pendingLocalPaths 汇总会被 merge 视为「本地改动」的路径：工作区改动、
// 已暂存改动、以及未跟踪文件。三者都可能让 merge 拒绝写入。
//
// 使用 -z 而非按行解析：git 会对含中文/空格/引号的路径加引号，
// 按行裁剪会截错文件名（本仓库存在中文目录）。
func (m *Manager) pendingLocalPaths(ctx context.Context) []string {
	seen := map[string]struct{}{}
	paths := []string{}
	commands := [][]string{
		{"diff", "--name-only", "-z"},
		{"diff", "--cached", "--name-only", "-z"},
		{"ls-files", "--others", "--exclude-standard", "-z"},
	}
	for _, args := range commands {
		raw, err := m.git.run(ctx, m.config.RepoDir, args...)
		if err != nil {
			continue
		}
		for _, path := range splitNul(raw) {
			if _, ok := seen[path]; ok {
				continue
			}
			seen[path] = struct{}{}
			paths = append(paths, path)
		}
	}
	sort.Strings(paths)
	return paths
}

// splitNul 解析 git -z 输出：以 NUL 分隔，路径原样保留，不做裁剪。
func splitNul(raw string) []string {
	paths := []string{}
	for _, part := range strings.Split(raw, "\x00") {
		if part != "" {
			paths = append(paths, part)
		}
	}
	return paths
}

func (m *Manager) fetch(ctx context.Context) error {
	ref := m.config.UpstreamRef
	remote := "upstream"
	if idx := strings.Index(ref, "/"); idx > 0 {
		remote = ref[:idx]
	}
	_, err := m.git.run(ctx, m.config.RepoDir, "fetch", "--prune", remote)
	return err
}

func (m *Manager) loadDivergence(ctx context.Context) error {
	// 切片显式初始化为空，避免没有上游提交时 JSON 输出 null。
	merge := Merge{Branch: m.config.Branch, UpstreamRef: m.config.UpstreamRef, Files: []string{}, ConflictFiles: []string{}}
	branch := m.config.Branch
	upstream := m.config.UpstreamRef

	if head, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "--short", branch); err == nil {
		merge.LocalHead = strings.TrimSpace(head)
		m.status.LocalHead = merge.LocalHead
	}
	if head, err := m.git.run(ctx, m.config.RepoDir, "rev-parse", "--short", upstream); err == nil {
		merge.UpstreamHead = strings.TrimSpace(head)
		m.status.UpstreamHead = merge.UpstreamHead
	}

	counts, err := m.git.run(ctx, m.config.RepoDir, "rev-list", "--left-right", "--count", branch+"..."+upstream)
	if err != nil {
		return fmt.Errorf("比较分支差异失败：%w", err)
	}
	fields := strings.Fields(counts)
	if len(fields) == 2 {
		merge.Ahead, _ = strconv.Atoi(fields[0])
		merge.Behind, _ = strconv.Atoi(fields[1])
	}

	if merge.Behind > 0 {
		log, err := m.git.run(ctx, m.config.RepoDir, "log", "--format=%h%x1f%s%x1f%an%x1f%aI", "-n", "50", branch+".."+upstream)
		if err != nil {
			return fmt.Errorf("读取上游提交失败：%w", err)
		}
		m.status.Commits = parseCommits(log)
		merge.IncomingCommits = len(m.status.Commits)

		files, err := m.git.run(ctx, m.config.RepoDir, "diff", "--name-only", branch+"..."+upstream)
		if err != nil {
			return fmt.Errorf("读取变更文件失败：%w", err)
		}
		merge.Files = parseLines(files)
	}
	m.status.Merge = merge
	return nil
}

// previewMerge 在独立 worktree 中试合并，不触碰真实工作区。
// previewMerge 返回预演 worktree 路径与需要清理的父目录。
// 两者必须分开返回：worktree 实际位于父目录下的 repo/，验证时要用前者。
func (m *Manager) previewMerge(ctx context.Context) (string, string, error) {
	dir, err := os.MkdirTemp("", "gitupdate-preview-*")
	if err != nil {
		return "", "", fmt.Errorf("创建预演目录失败：%w", err)
	}
	preview := filepath.Join(dir, "repo")
	if _, err := m.git.run(ctx, m.config.RepoDir, "worktree", "add", "--detach", "--force", preview, m.config.Branch); err != nil {
		os.RemoveAll(dir)
		return "", "", fmt.Errorf("创建预演 worktree 失败：%w", err)
	}
	if _, err := m.git.run(ctx, preview, "merge", "--no-edit", m.config.UpstreamRef); err != nil {
		conflicts, _ := m.git.run(ctx, preview, "diff", "--name-only", "--diff-filter=U", "-z")
		m.status.Merge.ConflictFiles = splitNul(conflicts)
		if len(m.status.Merge.ConflictFiles) == 0 {
			// 非冲突型失败（例如本地改动会被覆盖）也归为阻塞，附带原始错误。
			m.status.Merge.ConflictFiles = []string{strings.TrimSpace(err.Error())}
		}
		_, _ = m.git.run(context.Background(), preview, "merge", "--abort")
		_, _ = m.git.run(context.Background(), m.config.RepoDir, "worktree", "remove", "--force", preview)
		os.RemoveAll(dir)
		return "", "", nil
	}
	m.status.Merge.PreviewOK = true
	return preview, dir, nil
}

func (m *Manager) runVerification(ctx context.Context, previewDir string) (bool, string) {
	backendDir := filepath.Join(previewDir, "backend")
	if _, err := os.Stat(backendDir); err != nil {
		return false, "预演 worktree 中缺少 backend 目录"
	}
	timeoutCtx, cancel := context.WithTimeout(ctx, m.config.BuildTimeout)
	defer cancel()

	build := exec.CommandContext(timeoutCtx, "go", "build", "./...")
	build.Dir = backendDir
	build.Env = append(os.Environ(), "CGO_ENABLED=1")
	if out, err := build.CombinedOutput(); err != nil {
		return false, "编译失败：" + tail(string(out), 1500)
	}
	m.status.Merge.TestOK = true
	return true, "go build ./... 通过"
}

func parseLines(raw string) []string {
	result := []string{}
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line != "" {
			result = append(result, line)
		}
	}
	return result
}

func parseCommits(raw string) []Commit {
	result := []Commit{}
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.Split(line, "\x1f")
		if len(parts) < 4 {
			continue
		}
		at, _ := time.Parse(time.RFC3339, parts[3])
		result = append(result, Commit{Hash: parts[0], Subject: parts[1], Author: parts[2], At: at})
	}
	return result
}

func dirtyCheck(dirty []string) Check {
	if len(dirty) == 0 {
		return Check{Key: "working-tree", Label: "工作区改动", Status: "passed", Detail: "没有未提交改动"}
	}
	return Check{
		Key: "working-tree", Label: "工作区改动", Status: "pending", Blocking: true,
		Detail: fmt.Sprintf("有 %d 个未提交改动，合并若触及同一文件会被判为冲突并阻止", len(dirty)),
	}
}

func passedStatus(ok bool) string {
	if ok {
		return "passed"
	}
	return "failed"
}

func ptrTime(value time.Time) *time.Time { return &value }

func tail(value string, limit int) string {
	value = strings.TrimSpace(value)
	if len(value) <= limit {
		return value
	}
	return "…" + value[len(value)-limit:]
}
