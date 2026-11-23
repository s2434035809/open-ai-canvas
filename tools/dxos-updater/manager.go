package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"yingce/local-host-updater/hostupdate"
)

const (
	appID          = "dev-yingce-main"
	appManifestID  = "yingce-main"
	connectorID    = "yingce-local"
	dxosSessionEsc = "dxos"
)

// dxosConfig 描述 DXOS 版影策的构建形态：业务源码跟随 fork main，
// DXOS 适配层来自安装时同步的独立副本，打 ZIP 包后交给 DXOS 导入。
type dxosConfig struct {
	SourceDir       string
	AdapterDir      string
	CacheDir        string
	StateDir        string
	BackupDir       string
	OutputDir       string
	DXOSBaseURL     string
	BackendURL      string
	SourceRef       string
	UpstreamRef     string
	AutoFastForward bool
	StepTimeout     time.Duration
	StableWindow    time.Duration
}

type dxosManager struct {
	mu     sync.Mutex
	config dxosConfig
	status hostupdate.Status
	// dxosCookie 是 DXOS 桌面会话 cookie，运行期缓存；失效时重新登录。
	dxosCookie string
	// desktopPassword 非空 = 当前正处于「临时关闭桌面启动密码」的更新窗口内。
	desktopPassword *desktopPasswordSuspension
}

type dxosPersistedState struct {
	LatestRelease   *hostupdate.Release        `json:"latestRelease,omitempty"`
	LastBackup      *hostupdate.Backup         `json:"lastBackup,omitempty"`
	RollbackVersion string                     `json:"rollbackVersion,omitempty"`
	Operation       hostupdate.Operation       `json:"operation"`
	DesktopPassword *desktopPasswordSuspension `json:"desktopPassword,omitempty"`
}

// defaultRepoDir 假定二进制在 <repo>/tools/dxos-updater 或 <repo>/bin 下，
// 这样换机器/换目录不用改代码；不成立时用当前工作目录。
func defaultRepoDir() string {
	if executable, err := os.Executable(); err == nil {
		dir := filepath.Dir(executable)
		for i := 0; i < 3; i++ {
			if _, err := os.Stat(filepath.Join(dir, "dxos-app", "build.py")); err == nil {
				return dir
			}
			dir = filepath.Dir(dir)
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return "."
}

func newDXOSManager() (*dxosManager, error) {
	repo := env("UPDATER_REPO_DIR", defaultRepoDir())
	sourceDir := env("UPDATER_SOURCE_REPO_DIR", repo)
	adapterDir := env("UPDATER_ADAPTER_DIR", repo)
	cacheDir := env("UPDATER_CACHE_DIR", filepath.Join(repo, ".local", "cache"))
	stateDir := env("UPDATER_STATE_DIR", filepath.Join(repo, ".local", "state", "dxos-updater"))
	backupDir := env("UPDATER_BACKUP_DIR", filepath.Join(repo, ".local", "backups", "dxos-updater"))
	for _, dir := range []string{stateDir, backupDir} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return nil, err
		}
	}
	config := dxosConfig{
		SourceDir:       sourceDir,
		AdapterDir:      adapterDir,
		CacheDir:        cacheDir,
		StateDir:        stateDir,
		BackupDir:       backupDir,
		OutputDir:       env("UPDATER_OUTPUT_DIR", filepath.Join(adapterDir, "output", "dxos-app")),
		DXOSBaseURL:     env("UPDATER_DXOS_URL", "http://127.0.0.1:5275"),
		BackendURL:      env("UPDATER_BACKEND_URL", "http://127.0.0.1:1724"),
		SourceRef:       env("UPDATER_SOURCE_REF", "origin/main"),
		UpstreamRef:     env("UPDATER_UPSTREAM_REF", "upstream/main"),
		AutoFastForward: envBool("UPDATER_AUTO_FAST_FORWARD", true),
		StepTimeout:     60 * time.Minute,
		StableWindow:    15 * time.Second,
	}
	if err := config.validateMainRefs(); err != nil {
		return nil, err
	}
	manager := &dxosManager{
		config: config,
		status: hostupdate.Status{
			Supported:  true,
			Connected:  true,
			Repository: config.SourceRef,
			Deployment: "dxos-zip",
			Checks:     []hostupdate.Check{},
			Operation:  hostupdate.Operation{Phase: hostupdate.PhaseIdle, Logs: []hostupdate.LogEntry{}},
		},
	}
	manager.loadState()
	// 上次窗口没走完就退出时，先把被临时关闭的桌面启动密码还原，再对外服务。
	manager.recoverDesktopPassword()
	// 启动时尽力探一次已安装版本；DXOS 没起来也不影响进程可用。
	// 这次探测同样要管理会话，因此和检查一样走「秒级窗口」。
	initCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	_ = manager.suspendDesktopPassword(initCtx, "读取已安装版本")
	if installed, err := manager.dxosInstalledApp(initCtx); err == nil && installed != "" {
		manager.status.CurrentVersion = installed
	}
	_ = manager.restoreDesktopPassword()
	cancel()
	return manager, nil
}

// ---------------- 对外接口 ----------------

func (m *dxosManager) Snapshot() hostupdate.Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.snapshotLocked()
}

func (m *dxosManager) Check(ctx context.Context) (hostupdate.Status, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.status.Operation.Phase = hostupdate.PhaseChecking
	m.logLocked(hostupdate.PhaseChecking, "读取 fork main 与上游状态")
	m.saveLocked()

	// 开了桌面启动密码时，本机管理会话会被 DXOS 403 拒绝；这里只在读取期间
	// 临时关闭它，读完立刻还原（窗口为秒级）。defer 注册在 Unlock 之后，
	// 因此还原时仍持有锁。
	if err := m.suspendDesktopPasswordLocked(ctx, "检查更新"); err != nil {
		m.logLocked(hostupdate.PhaseChecking, "临时关闭「桌面启动需要密码」失败："+err.Error())
	}
	defer m.restoreDesktopPasswordLocked()

	installed, err := m.dxosInstalledApp(ctx)
	if err != nil {
		m.status.Connected = false
		m.status.Operation.Phase = hostupdate.PhaseFailed
		m.status.Operation.Error = "连接 DXOS 失败：" + err.Error()
		m.logLocked(hostupdate.PhaseFailed, m.status.Operation.Error)
		m.saveLocked()
		return m.snapshotLocked(), err
	}
	m.status.Connected = true
	m.status.CurrentVersion = installed
	release, targetCommit, err := m.resolveTarget(ctx)
	if err != nil {
		m.status.Operation.Phase = hostupdate.PhaseFailed
		m.status.Operation.Error = err.Error()
		m.logLocked(hostupdate.PhaseFailed, "检查更新失败："+err.Error())
		m.saveLocked()
		return m.snapshotLocked(), err
	}
	current, currentErr := m.installedSource(ctx)
	if currentErr != nil {
		m.logLocked(hostupdate.PhaseChecking, "读取已安装构建来源失败："+currentErr.Error())
	}
	targetAdapterSHA, err := adapterFingerprint(filepath.Join(m.config.AdapterDir, "dxos-app"))
	if err != nil {
		m.status.Operation.Phase = hostupdate.PhaseFailed
		m.status.Operation.Error = "读取 DXOS 适配层失败：" + err.Error()
		m.logLocked(hostupdate.PhaseFailed, m.status.Operation.Error)
		m.saveLocked()
		return m.snapshotLocked(), err
	}
	m.status.LatestRelease = release
	commitChanged := currentErr != nil || !sameCommit(targetCommit, current.Commit)
	adapterChanged := currentErr != nil || !sameDigest(targetAdapterSHA, current.AdapterSHA256)
	m.status.UpdateAvailable = commitChanged || adapterChanged
	if m.status.UpdateAvailable {
		m.status.Operation.Phase = hostupdate.PhaseReady
		reason := fmt.Sprintf("可更新到 %s（main %s）", release.Version, short(targetCommit))
		if !commitChanged && adapterChanged {
			reason = fmt.Sprintf("DXOS 适配层有更新，可重装 %s（main %s）", release.Version, short(targetCommit))
		}
		m.logLocked(hostupdate.PhaseReady, reason)
	} else {
		m.status.Operation.Phase = hostupdate.PhaseNoUpdate
		m.logLocked(hostupdate.PhaseNoUpdate, "DXOS 影策已是最新 main 提交和适配层")
	}
	m.status.Operation.Error = ""
	m.saveLocked()
	return m.snapshotLocked(), nil
}

func (m *dxosManager) StartUpdate(targetVersion string) (hostupdate.Status, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.status.Operation.Phase.Active() {
		return m.snapshotLocked(), errors.New("已有更新操作正在进行")
	}
	if m.status.LatestRelease == nil || m.status.LatestRelease.Version != targetVersion {
		return m.snapshotLocked(), errors.New("目标版本与最近一次检查结果不一致，请重新检查")
	}
	fromVersion := m.status.CurrentVersion
	now := time.Now().UTC()
	m.status.Operation = hostupdate.Operation{
		ID:            short(fmt.Sprintf("%d", now.UnixNano())),
		Phase:         hostupdate.PhasePreflight,
		FromVersion:   fromVersion,
		TargetVersion: targetVersion,
		StartedAt:     &now,
		Logs:          []hostupdate.LogEntry{{At: now, Phase: hostupdate.PhasePreflight, Message: "开始更新前检查"}},
	}
	m.saveLocked()
	go m.runUpdate(fromVersion, targetVersion)
	return m.snapshotLocked(), nil
}

func (m *dxosManager) StartRollback(reason string) (hostupdate.Status, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.status.Operation.Phase.Active() {
		return m.snapshotLocked(), errors.New("已有更新操作正在进行")
	}
	if m.status.RollbackVersion == "" || m.status.LastBackup == nil {
		return m.snapshotLocked(), errors.New("没有可用的回退版本或已校验备份")
	}
	if m.status.RollbackVersion == m.status.CurrentVersion {
		return m.snapshotLocked(), errors.New("当前版本与可回退版本相同，无需回退")
	}
	now := time.Now().UTC()
	target := m.status.RollbackVersion
	m.status.Operation = hostupdate.Operation{
		ID:            short(fmt.Sprintf("%d", now.UnixNano())),
		Phase:         hostupdate.PhaseRollingBack,
		FromVersion:   m.status.CurrentVersion,
		TargetVersion: target,
		StartedAt:     &now,
		Logs:          []hostupdate.LogEntry{{At: now, Phase: hostupdate.PhaseRollingBack, Message: "管理员发起回退：" + strings.TrimSpace(reason)}},
	}
	backup := *m.status.LastBackup
	m.saveLocked()
	go m.runRollback(target, backup)
	return m.snapshotLocked(), nil
}

// ---------------- 状态 ----------------

func (m *dxosManager) snapshotLocked() hostupdate.Status {
	status := m.status
	status.Supported = true
	status.Checks = []hostupdate.Check{
		{Key: "updater", Label: "DXOS 更新器", Status: "passed", Detail: "unix socket", Blocking: true},
		{Key: "dxos", Label: "DXOS 宿主", Status: "passed", Detail: m.config.DXOSBaseURL, Blocking: true},
		{Key: "backup", Label: "数据目录备份", Status: "pending", Detail: "开始更新后自动创建", Blocking: true},
		{Key: "build", Label: "后端与前端构建", Status: "pending", Detail: "从 " + m.config.SourceRef + " 导出并叠加 DXOS 适配", Blocking: true},
		{Key: "install", Label: "DXOS 导入安装", Status: "pending", Detail: "通过 DXOS 本地导入接口覆盖安装", Blocking: true},
	}
	if m.status.LastBackup != nil {
		status.Checks[2].Status = "passed"
		status.Checks[2].Detail = m.status.LastBackup.ID
	}
	if status.CurrentVersion != "" && m.status.Connected {
		status.Checks[4].Status = "passed"
		status.Checks[4].Detail = "已安装 " + status.CurrentVersion
	}
	status.Operation.Logs = append([]hostupdate.LogEntry{}, status.Operation.Logs...)
	return status
}

func (m *dxosManager) logLocked(phase hostupdate.Phase, message string) {
	m.status.Operation.Logs = append(m.status.Operation.Logs, hostupdate.LogEntry{At: time.Now().UTC(), Phase: phase, Message: message})
	if len(m.status.Operation.Logs) > 200 {
		m.status.Operation.Logs = m.status.Operation.Logs[len(m.status.Operation.Logs)-200:]
	}
}

func (m *dxosManager) setPhase(phase hostupdate.Phase, message string) {
	m.mu.Lock()
	m.status.Operation.Phase = phase
	m.logLocked(phase, message)
	m.saveLocked()
	m.mu.Unlock()
}

func (m *dxosManager) statePath() string { return filepath.Join(m.config.StateDir, "state.json") }

func (m *dxosManager) loadState() {
	data, err := os.ReadFile(m.statePath())
	if err != nil {
		return
	}
	var state dxosPersistedState
	if json.Unmarshal(data, &state) != nil {
		return
	}
	m.status.LatestRelease = state.LatestRelease
	m.status.LastBackup = state.LastBackup
	m.status.RollbackVersion = state.RollbackVersion
	m.desktopPassword = state.DesktopPassword
	if state.Operation.Phase != "" {
		m.status.Operation = state.Operation
	}
	if m.status.Operation.Logs == nil {
		m.status.Operation.Logs = []hostupdate.LogEntry{}
	}
	if m.status.Operation.Phase.Active() {
		m.status.Operation.Phase = hostupdate.PhaseManualIntervention
		m.status.Operation.Error = "更新器在操作期间退出，请检查 DXOS 与数据目录后手工处理"
	}
}

func (m *dxosManager) saveLocked() {
	state := dxosPersistedState{
		LatestRelease:   m.status.LatestRelease,
		LastBackup:      m.status.LastBackup,
		RollbackVersion: m.status.RollbackVersion,
		Operation:       m.status.Operation,
		DesktopPassword: m.desktopPassword,
	}
	data, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return
	}
	temporary := m.statePath() + ".tmp"
	if os.WriteFile(temporary, data, 0o600) == nil {
		_ = os.Rename(temporary, m.statePath())
	}
}

// ---------------- 上游解析 ----------------

func (m *dxosManager) resolveTarget(ctx context.Context) (*hostupdate.Release, string, error) {
	if err := m.config.validateMainRefs(); err != nil {
		return nil, "", err
	}
	if out, err := m.git(ctx, m.config.SourceDir, "fetch", "origin", "--prune", "--no-tags"); err != nil {
		return nil, "", fmt.Errorf("拉取 fork origin 失败：%s", strings.TrimSpace(out))
	}
	if out, err := m.git(ctx, m.config.SourceDir, "fetch", "upstream", "--prune", "--no-tags"); err != nil {
		return nil, "", fmt.Errorf("拉取上游失败：%s", strings.TrimSpace(out))
	}
	sourceOut, err := m.git(ctx, m.config.SourceDir, "rev-parse", m.config.SourceRef)
	if err != nil {
		return nil, "", fmt.Errorf("解析 %s 失败：%s", m.config.SourceRef, strings.TrimSpace(sourceOut))
	}
	upstreamOut, err := m.git(ctx, m.config.SourceDir, "rev-parse", m.config.UpstreamRef)
	if err != nil {
		return nil, "", fmt.Errorf("解析上游提交失败：%s", strings.TrimSpace(upstreamOut))
	}
	source := strings.TrimSpace(sourceOut)
	upstream := strings.TrimSpace(upstreamOut)
	divergenceOut, err := m.git(ctx, m.config.SourceDir, "rev-list", "--left-right", "--count", source+"..."+upstream)
	if err != nil {
		return nil, "", fmt.Errorf("比较 fork main 与上游失败：%s", strings.TrimSpace(divergenceOut))
	}
	ahead, behind, err := parseAheadBehind(divergenceOut)
	if err != nil {
		return nil, "", err
	}
	fastForwarded := false
	// fork main 可以带自己的提交；只有 fork 没有自有提交时才自动快进，
	// 否则 push 会变成非快进，覆盖用户 fork 上的定制提交。
	if ahead == 0 && behind > 0 && m.config.AutoFastForward {
		if out, err := m.git(ctx, m.config.SourceDir, "push", "origin", upstream+":refs/heads/main"); err != nil {
			return nil, "", fmt.Errorf("自动快进 fork main 失败：%s；请确认更新器运行账户对 origin 有 push 权限（SSH key 或 Git 凭据）", strings.TrimSpace(out))
		}
		m.logLocked(hostupdate.PhaseChecking, fmt.Sprintf("已将 fork main 自动快进：%s → %s", short(source), short(upstream)))
		source = upstream
		behind = 0
		ahead = 0
		fastForwarded = true
	}
	versionOut, err := m.git(ctx, m.config.SourceDir, "show", source+":VERSION")
	if err != nil {
		return nil, "", fmt.Errorf("读取 VERSION 失败：%s", strings.TrimSpace(versionOut))
	}
	version := strings.TrimPrefix(strings.TrimSpace(versionOut), "v")
	subjectOut, _ := m.git(ctx, m.config.SourceDir, "log", "-1", "--format=%s", source)
	dateOut, _ := m.git(ctx, m.config.SourceDir, "log", "-1", "--format=%cI", source)
	publishedAt, _ := time.Parse(time.RFC3339, strings.TrimSpace(dateOut))
	syncNote := ""
	if fastForwarded {
		syncNote = "\n自动同步：检查时已将 fork main 快进到上游提交"
	}
	body := fmt.Sprintf("跟随 fork main：%s\n\n提交：%s\n上游 main：%s（fork 自有 %d 个提交，落后 %d 个提交）%s\n构建方式：从 fork origin/main 导出业务源码，叠加 DXOS 适配后打包 ZIP",
		strings.TrimSpace(subjectOut), source, short(upstream), ahead, behind, syncNote)
	release := &hostupdate.Release{
		Version:     "v" + version + "-" + short(source),
		Name:        "main " + version + " · " + short(source),
		Body:        body,
		URL:         "https://github.com/ddcat-ai/open-ai-canvas/commit/" + source,
		PublishedAt: publishedAt,
		Prerelease:  false,
	}
	return release, source, nil
}

func (config dxosConfig) validateMainRefs() error {
	if config.SourceRef != "origin/main" || config.UpstreamRef != "upstream/main" {
		return errors.New("DXOS 在线更新仅允许 origin/main，以上游 upstream/main 为对照；拒绝 dev 或其它源码引用")
	}
	return nil
}

func parseAheadBehind(output string) (ahead, behind int, err error) {
	fields := strings.Fields(output)
	if len(fields) != 2 {
		return 0, 0, fmt.Errorf("无法解析 fork main 与上游的差异：%q", strings.TrimSpace(output))
	}
	ahead, err = strconv.Atoi(fields[0])
	if err != nil {
		return 0, 0, fmt.Errorf("无法解析 fork main 领先提交数：%q", fields[0])
	}
	behind, err = strconv.Atoi(fields[1])
	if err != nil {
		return 0, 0, fmt.Errorf("无法解析 fork main 落后提交数：%q", fields[1])
	}
	return ahead, behind, nil
}

// ---------------- 更新主流程 ----------------

func (m *dxosManager) runUpdate(fromVersion, targetVersion string) {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Minute)
	defer cancel()

	commit, _, err := parseLocalTarget(targetVersion)
	if err != nil {
		m.fail(hostupdate.PhaseFailed, err)
		return
	}

	m.setPhase(hostupdate.PhasePreflight, "校验目标提交与工具链")
	if err := m.preflight(ctx, commit); err != nil {
		m.fail(hostupdate.PhaseFailed, err)
		return
	}

	m.setPhase(hostupdate.PhaseBackingUp, "备份 DXOS 数据目录")
	// 升级备份保留供用户恢复；磁盘不足由预检明确拒绝，不自动删除历史备份。
	backup, err := m.createBackup(fromVersion)
	if err != nil {
		m.fail(hostupdate.PhaseFailed, err)
		return
	}
	m.mu.Lock()
	m.status.LastBackup = &backup
	m.status.RollbackVersion = fromVersion
	m.saveLocked()
	m.mu.Unlock()

	m.setPhase(hostupdate.PhasePulling, "编译后端并构建前端（约 10-20 分钟）")
	zipPath, err := m.buildPackage(ctx, commit)
	if err != nil {
		m.fail(hostupdate.PhaseFailed, err)
		return
	}
	packageSource, err := readPackageBuildSource(zipPath)
	if err != nil {
		m.fail(hostupdate.PhaseFailed, fmt.Errorf("安装包构建来源不可用：%w", err))
		return
	}
	if !sameCommit(commit, packageSource.Commit) {
		m.fail(hostupdate.PhaseFailed, fmt.Errorf("安装包 commit 为 %s，与目标 %s 不一致", short(packageSource.Commit), short(commit)))
		return
	}
	if packageSource.AdapterSHA256 == "" {
		m.fail(hostupdate.PhaseFailed, errors.New("安装包缺少 DXOS 适配层指纹，拒绝安装，避免同 commit 的旧适配层被误认为最新"))
		return
	}
	targetAdapterSHA, err := adapterFingerprint(filepath.Join(m.config.AdapterDir, "dxos-app"))
	if err != nil {
		m.fail(hostupdate.PhaseFailed, fmt.Errorf("读取当前 DXOS 适配层失败：%w", err))
		return
	}
	if !sameDigest(packageSource.AdapterSHA256, targetAdapterSHA) {
		m.fail(hostupdate.PhaseFailed, fmt.Errorf(
			"安装包适配层指纹为 %s，当前目标为 %s，拒绝安装旧包",
			short(packageSource.AdapterSHA256), short(targetAdapterSHA)))
		return
	}

	m.setPhase(hostupdate.PhaseSwitching, "通过 DXOS 导入接口安装")
	// 导入、校验、失败回退都要 DXOS 管理会话；窗口从这里开到最后一步结束。
	if err := m.suspendDesktopPassword(ctx, "导入安装包"); err != nil {
		m.fail(hostupdate.PhaseFailed, err)
		return
	}
	defer m.restoreDesktopPassword()
	if err := m.installPackage(ctx, zipPath); err != nil {
		// 导入失败 = 应用根本没被替换，当前安装还是原版本。
		// 此时绝不能调 DXOS 回退：那会退到更早的历史版本（可能是别的包），
		// 还会白白覆盖一遍数据目录。只如实报错，让用户重试。
		m.fail(hostupdate.PhaseFailed, fmt.Errorf("导入安装包失败，当前版本未改动：%w", err))
		return
	}

	m.setPhase(hostupdate.PhaseVerifying, "验证 DXOS 已加载新版本")
	installed, err := m.waitInstalled(ctx, commit, packageSource.AdapterSHA256)
	if err != nil {
		// 包已经换掉了但新后端没起来，这才需要恢复数据并回退应用。
		m.rollbackTo(fromVersion, backup, fmt.Errorf("新版本未生效：%w", err))
		return
	}

	m.mu.Lock()
	now := time.Now().UTC()
	m.status.Operation.Phase = hostupdate.PhaseSucceeded
	m.status.Operation.FinishedAt = &now
	m.status.Operation.Error = ""
	m.status.RollbackVersion = fromVersion
	m.status.CurrentVersion = installed
	m.status.UpdateAvailable = false
	m.logLocked(hostupdate.PhaseSucceeded, fmt.Sprintf("DXOS 影策已更新到 %s（main %s）", installed, short(commit)))
	m.saveLocked()
	m.mu.Unlock()
}

func (m *dxosManager) runRollback(targetVersion string, backup hostupdate.Backup) {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Minute)
	defer cancel()
	m.setPhase(hostupdate.PhaseRollingBack, "恢复数据目录并回退 DXOS 应用")
	if err := m.suspendDesktopPassword(ctx, "回退应用"); err != nil {
		m.manual(err)
		return
	}
	defer m.restoreDesktopPassword()
	if err := m.stopBackend(ctx); err != nil {
		m.manual(fmt.Errorf("无法停止影策后端，已中止回退：%w", err))
		return
	}
	isolatedPath, err := m.restoreBackup(ctx, backup)
	if err != nil {
		m.manual(fmt.Errorf("恢复数据目录失败：%w", err))
		return
	}
	m.setPhase(hostupdate.PhaseRollingBack, "数据目录已恢复，隔离副本保留在 "+isolatedPath)
	if err := m.rollbackDXOSApp(ctx, targetVersion); err != nil {
		m.manual(err)
		return
	}
	installed, err := m.dxosInstalledApp(ctx)
	if err != nil {
		m.manual(fmt.Errorf("应用已回退但无法读取当前版本：%w", err))
		return
	}
	if installed == "" {
		m.manual(errors.New("应用已回退但 DXOS 未返回影策版本"))
		return
	}
	if err := m.resumeConnector(ctx, installed); err != nil {
		m.manual(fmt.Errorf("应用已回退到 %s，但连接器未能恢复健康：%w", installed, err))
		return
	}
	m.mu.Lock()
	now := time.Now().UTC()
	m.status.Operation.Phase = hostupdate.PhaseRolledBack
	m.status.Operation.FinishedAt = &now
	m.status.RollbackVersion = m.status.CurrentVersion
	m.status.CurrentVersion = installed
	m.logLocked(hostupdate.PhaseRolledBack, "已回退到 "+installed+"；隔离数据目录："+isolatedPath)
	m.saveLocked()
	m.mu.Unlock()
}

func (m *dxosManager) rollbackTo(fromVersion string, backup hostupdate.Backup, cause error) {
	// 失败原因必须留在操作记录里：否则用户只看到"自动回退完成"，不知道新版本为什么没装上。
	m.mu.Lock()
	m.status.Operation.Error = cause.Error()
	m.logLocked(hostupdate.PhaseRollingBack, "更新失败："+cause.Error())
	m.mu.Unlock()
	m.setPhase(hostupdate.PhaseRollingBack, "更新失败，自动回退")
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	if err := m.stopBackend(ctx); err != nil {
		m.manual(fmt.Errorf("无法停止影策后端，已中止回退：%w", err))
		return
	}
	isolatedPath, err := m.restoreBackup(ctx, backup)
	if err != nil {
		m.manual(err)
		return
	}
	m.setPhase(hostupdate.PhaseRollingBack, "数据目录已恢复，隔离副本保留在 "+isolatedPath)
	if err := m.rollbackDXOSApp(ctx, fromVersion); err != nil {
		m.manual(err)
		return
	}
	installed, err := m.dxosInstalledApp(ctx)
	if err != nil {
		m.manual(fmt.Errorf("应用已回退但无法读取当前版本：%w", err))
		return
	}
	if installed == "" {
		m.manual(errors.New("应用已回退但 DXOS 未返回影策版本"))
		return
	}
	if err := m.resumeConnector(ctx, installed); err != nil {
		m.manual(fmt.Errorf("应用已回退到 %s，但连接器未能恢复健康：%w", installed, err))
		return
	}
	m.mu.Lock()
	now := time.Now().UTC()
	m.status.Operation.Phase = hostupdate.PhaseRolledBack
	m.status.Operation.FinishedAt = &now
	m.status.Operation.AutomaticRollback = true
	// 回退成功后把「可回退目标」换成刚被换下的版本；否则重复点回退会一路退到更老的版本。
	m.status.RollbackVersion = m.status.CurrentVersion
	m.status.CurrentVersion = installed
	m.logLocked(hostupdate.PhaseRolledBack, "自动回退完成："+installed+"；隔离数据目录："+isolatedPath+errSuffix(m.status.Operation.Error))
	m.saveLocked()
	m.mu.Unlock()
}

func errSuffix(err string) string {
	if strings.TrimSpace(err) == "" {
		return ""
	}
	return "（失败原因：" + err + "）"
}

func (m *dxosManager) fail(phase hostupdate.Phase, err error) {
	m.mu.Lock()
	m.status.Operation.Phase = phase
	m.status.Operation.Error = err.Error()
	m.logLocked(phase, err.Error())
	m.saveLocked()
	m.mu.Unlock()
}

func (m *dxosManager) manual(err error) {
	m.mu.Lock()
	m.status.Operation.Phase = hostupdate.PhaseManualIntervention
	m.status.Operation.Error = err.Error()
	m.logLocked(hostupdate.PhaseManualIntervention, err.Error())
	m.saveLocked()
	m.mu.Unlock()
}
