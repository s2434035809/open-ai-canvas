package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"yingce/local-host-updater/hostupdate"
)

// ---------------- 预检 ----------------

func (m *dxosManager) preflight(ctx context.Context, commit string) error {
	if err := m.validateMainTarget(ctx, commit); err != nil {
		return err
	}
	// 业务源码来自 origin/main 的 git archive，与 dev 工作区是否干净无关。
	// DXOS 适配层来自安装时同步的独立副本，因此这里只校验目标提交和本机工具链。
	if out, err := m.git(ctx, m.config.SourceDir, "cat-file", "-e", commit+"^{commit}"); err != nil {
		return fmt.Errorf("提交不存在：%s（%s）", short(commit), strings.TrimSpace(out))
	}
	buildScript := filepath.Join(m.config.AdapterDir, "dxos-app", "build.py")
	if _, err := os.Stat(buildScript); err != nil {
		return fmt.Errorf("DXOS 适配层不可用：%s", buildScript)
	}
	if _, err := exec.LookPath("python3"); err != nil {
		return errors.New("找不到 python3")
	}
	if _, err := m.lookTool("bun"); err != nil {
		return errors.New("找不到 Bun：DXOS 在线更新使用本机 Bun 构建前端，请安装 Bun 1.x 后重试")
	}
	dataDir, err := m.dxosDataDir()
	if err != nil {
		return err
	}
	if err := m.preflightMainLedger(ctx, dataDir); err != nil {
		return err
	}
	return m.checkDisk()
}

func (m *dxosManager) validateMainTarget(ctx context.Context, commit string) error {
	if err := m.config.validateMainRefs(); err != nil {
		return err
	}
	target, err := m.git(ctx, m.config.SourceDir, "rev-parse", "--verify", commit+"^{commit}")
	if err != nil {
		return fmt.Errorf("目标提交不存在：%s", short(commit))
	}
	main, err := m.git(ctx, m.config.SourceDir, "rev-parse", "--verify", "origin/main^{commit}")
	if err != nil || strings.TrimSpace(target) != strings.TrimSpace(main) {
		return errors.New("目标不是当前 origin/main 提交，请重新检查更新；拒绝安装 dev 或历史包")
	}
	migrations, err := m.git(ctx, m.config.SourceDir, "show", strings.TrimSpace(target)+":backend/internal/database/migrations.go")
	if err != nil || !regexp.MustCompile(`version:\s*60,\s*name:\s*"user_feedbacks"`).MatchString(migrations) {
		return errors.New("目标源码不具备 main 迁移计划，拒绝以 main 标记打包")
	}
	return nil
}

func (m *dxosManager) preflightMainLedger(ctx context.Context, dataDir string) error {
	script := `const bridge = require(process.argv[1]);
try {
  const result = bridge.checkMainMigrationLedger(process.argv[2]);
  if (!['missing', 'noop', 'migration_required'].includes(result.status)) throw new Error('适配层不支持只读预检');
  console.log(JSON.stringify(result));
} catch (error) { console.error(error.message); process.exit(1); }`
	out, err := m.run(ctx, "", 30*time.Second, "node", "-e", script,
		filepath.Join(m.config.AdapterDir, "dxos-app", "mcp", "migration-bridge.js"), dataDir)
	if err != nil {
		return fmt.Errorf("main 更新数据库兼容预检失败，当前应用和数据未切换：%s", strings.TrimSpace(out))
	}
	return nil
}

func (m *dxosManager) lookTool(name string) (string, error) {
	candidates := []string{"/usr/local/bin/" + name, "/opt/homebrew/bin/" + name, "/usr/bin/" + name}
	if home, err := os.UserHomeDir(); err == nil {
		// launchd 的 PATH 精简时，也检查用户级运行时安装目录。
		candidates = append(candidates,
			filepath.Join(home, ".docker", "bin", name),
			filepath.Join(home, ".npm-global", "bin", name),
			filepath.Join(home, ".bun", "bin", name),
			filepath.Join(home, ".local", "bin", name),
		)
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}
	return exec.LookPath(name)
}

// ---------------- 构建 ----------------

// buildPackage 在目标提交上编译后端、构建前端并打出 DXOS ZIP，返回包路径。
//
// 构建全程在 git archive 导出的临时目录里进行：不切换分支、不碰用户当前检出，
// 所以后台点「更新」不会影响正在编辑的工作区。
func (m *dxosManager) buildPackage(ctx context.Context, commit string) (string, error) {
	if err := m.validateMainTarget(ctx, commit); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp("", "yingce-dxos-build-")
	if err != nil {
		return "", err
	}
	defer func() { _ = os.RemoveAll(stage) }()

	m.setPhase(hostupdate.PhasePulling, "导出目标提交源码")
	archivePath := filepath.Join(stage, "source.tar")
	if out, err := m.git(ctx, m.config.SourceDir, "archive", "--format=tar", "-o", archivePath, commit); err != nil {
		return "", fmt.Errorf("导出源码失败：%s", strings.TrimSpace(out))
	}
	sourceDir := filepath.Join(stage, "source")
	if err := os.MkdirAll(sourceDir, 0o755); err != nil {
		return "", err
	}
	if out, err := m.run(ctx, "", 10*time.Minute, "tar", "-C", sourceDir, "-xf", archivePath); err != nil {
		return "", fmt.Errorf("展开源码失败：%s", tail(out, 800))
	}

	m.setPhase(hostupdate.PhasePulling, "编译目标提交的后端")
	backendBin := filepath.Join(stage, "yingce-backend")
	buildEnv := []string{"YINGCE_SOURCE_ROOT=" + sourceDir}
	for key, path := range map[string]string{
		"GOMODCACHE": filepath.Join(m.config.CacheDir, "go-mod"),
		"GOCACHE":    filepath.Join(m.config.CacheDir, "go-build"),
	} {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			buildEnv = append(buildEnv, key+"="+path)
		}
	}
	if out, err := m.runEnv(ctx, sourceDir, 30*time.Minute,
		buildEnv,
		"python3", filepath.Join(m.config.AdapterDir, "dxos-app", "build-backend.py"),
		"--output", backendBin, "--commit", commit); err != nil {
		return "", fmt.Errorf("编译后端失败：%s", tail(out, 1500))
	}

	m.setPhase(hostupdate.PhasePulling, "构建前端并打包 ZIP")
	buildStarted := time.Now().Add(-2 * time.Second)
	if out, err := m.run(ctx, m.config.AdapterDir, 60*time.Minute, "python3",
		filepath.Join(m.config.AdapterDir, "dxos-app", "rebuild.py"),
		"--source-root", sourceDir,
		"--commit", commit,
		"--lineage", "main",
		"--refresh-deps",
		"--package-script", filepath.Join(m.config.AdapterDir, "dxos-app", "build.py"),
		"--backend-bin", backendBin); err != nil {
		return "", fmt.Errorf("打包失败：%s", tail(out, 1800))
	}

	zips, err := filepath.Glob(filepath.Join(m.config.OutputDir, "yingce-main-v*.zip"))
	if err != nil || len(zips) == 0 {
		return "", errors.New("未找到生成的 DXOS 安装包")
	}
	sort.Slice(zips, func(i, j int) bool {
		left, _ := os.Stat(zips[i])
		right, _ := os.Stat(zips[j])
		if left == nil || right == nil {
			return false
		}
		return left.ModTime().After(right.ModTime())
	})
	latest := zips[0]
	stat, err := os.Stat(latest)
	if err != nil {
		return "", err
	}
	// 输出目录保留历史包，不能按文件名或“最新”直接取：若本次打包提前失败，
	// 排序会把上一次的旧 ZIP 当成结果。只接受本次构建之后写出的包。
	if stat.ModTime().Before(buildStarted) {
		return "", fmt.Errorf("本次构建未产出新的安装包，输出目录最新的 %s 是旧包（%s）", filepath.Base(latest), stat.ModTime().Format(time.RFC3339))
	}
	if stat.Size() > 200<<20 {
		return "", fmt.Errorf("安装包 %.1f MB 超过 DXOS 导入上限 200 MB", float64(stat.Size())/(1<<20))
	}
	return latest, nil
}

// ---------------- DXOS 交互 ----------------

type dxosApp struct {
	ID       string `json:"id"`
	Manifest struct {
		Version string `json:"version"`
		Build   int64  `json:"build"`
	} `json:"manifest"`
}

// dxosLogin 用桌面管理员凭据换 session cookie。DXOS 只在 127.0.0.1 接受该接口。
func (m *dxosManager) dxosLogin(ctx context.Context) (string, error) {
	if m.dxosCookie != "" {
		return m.dxosCookie, nil
	}
	secret := strings.TrimSpace(os.Getenv("DXOS_DESKTOP_AUTH_SECRET"))
	if secret == "" {
		var err error
		secret, err = readDXOSDesktopSecret()
		if err != nil {
			return "", err
		}
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, m.config.DXOSBaseURL+"/api/auth/desktop-session", nil)
	if err != nil {
		return "", err
	}
	request.Header.Set("x-dx-desktop-auth", secret)
	response, err := (&http.Client{Timeout: 10 * time.Second}).Do(request)
	if err != nil {
		return "", fmt.Errorf("连接 DXOS 失败：%w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 2000))
		return "", fmt.Errorf("DXOS 桌面会话失败（HTTP %d）：%s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	// DXOS 0.6.5 起按传输层分开了会话 cookie：HTTPS 用 ccs_session，
	// 明文 HTTP 用 ccs_session_http。这里两个都收，避免被宿主升级打断更新。
	var pairs []string
	for _, cookie := range response.Cookies() {
		if cookie.Name == "ccs_session" || cookie.Name == "ccs_session_http" {
			pairs = append(pairs, cookie.Name+"="+cookie.Value)
		}
	}
	if len(pairs) == 0 {
		return "", errors.New("DXOS 未返回会话 cookie")
	}
	m.dxosCookie = strings.Join(pairs, "; ")
	return m.dxosCookie, nil
}

// readDXOSDesktopSecret 从正在运行的 DXOS 进程环境里读取桌面凭据。
// DXOS 由本机用户启动，凭据仅用于本地导入接口，不落盘。
func readDXOSDesktopSecret() (string, error) {
	out, err := exec.Command("lsof", "-nP", "-iTCP:5275", "-sTCP:LISTEN", "-t").Output()
	if err != nil {
		return "", errors.New("DXOS 未在运行（5275 端口无监听）")
	}
	pid := strings.TrimSpace(strings.Split(strings.TrimSpace(string(out)), "\n")[0])
	if pid == "" {
		return "", errors.New("DXOS 未在运行")
	}
	env, err := exec.Command("ps", "eww", "-p", pid).Output()
	if err != nil {
		return "", fmt.Errorf("读取 DXOS 进程环境失败：%w", err)
	}
	for _, field := range strings.Split(string(env), " ") {
		if strings.HasPrefix(field, "DX_DESKTOP_AUTH_SECRET=") {
			secret := strings.TrimPrefix(field, "DX_DESKTOP_AUTH_SECRET=")
			if len(secret) >= 32 {
				return secret, nil
			}
		}
	}
	return "", errors.New("未从 DXOS 进程读到桌面凭据")
}

func (m *dxosManager) dxosRequest(ctx context.Context, method, path string, body io.Reader, contentType string) ([]byte, error) {
	// 单次更新可能跑十几分钟，期间 DXOS 会话可能过期；401 时重新登录并重放一次。
	// body 必须是可重读的：调用方传 *bytes.Buffer / *bytes.Reader，这里统一复制一份。
	//
	// 装包 ZIP 约 130 MB、DXOS 导入接口上限 200 MB，这里必须整体复制：
	// 一旦被截断，multipart 会停在半个文件中间，DXOS 侧 busboy 会以
	// "Unexpected end of form" 抛错，导入接口返回 HTTP 500。
	const maxBodyBytes = 256 << 20
	var payload []byte
	if body != nil {
		var err error
		payload, err = io.ReadAll(io.LimitReader(body, maxBodyBytes+1))
		if err != nil {
			return nil, err
		}
		if len(payload) > maxBodyBytes {
			return nil, fmt.Errorf("请求体超过 %d MB，拒绝上传", maxBodyBytes>>20)
		}
	}
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			m.dxosCookie = ""
		}
		cookie, err := m.dxosLogin(ctx)
		if err != nil {
			return nil, err
		}
		var reader io.Reader
		if payload != nil {
			reader = bytes.NewReader(payload)
		}
		request, err := http.NewRequestWithContext(ctx, method, m.config.DXOSBaseURL+path, reader)
		if err != nil {
			return nil, err
		}
		request.Header.Set("Cookie", cookie)
		if contentType != "" {
			request.Header.Set("Content-Type", contentType)
		}
		response, err := (&http.Client{Timeout: 5 * time.Minute}).Do(request)
		if err != nil {
			return nil, err
		}
		data, _ := io.ReadAll(io.LimitReader(response.Body, 4<<20))
		response.Body.Close()
		if response.StatusCode == http.StatusUnauthorized && attempt == 0 {
			continue
		}
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return data, fmt.Errorf("DXOS 返回 HTTP %d：%s", response.StatusCode, strings.TrimSpace(tail(string(data), 800)))
		}
		return data, nil
	}
	return nil, errors.New("DXOS 会话认证失败")
}

// dxosInstalledApp 返回当前安装的影策版本标识（version+build）。
func (m *dxosManager) dxosInstalledApp(ctx context.Context) (string, error) {
	data, err := m.dxosRequest(ctx, http.MethodGet, "/api/market/developer-apps", nil, "")
	if err != nil {
		return "", err
	}
	var payload struct {
		Apps []dxosApp `json:"apps"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return "", fmt.Errorf("解析 DXOS 应用列表失败：%w", err)
	}
	for _, app := range payload.Apps {
		if app.ID == appID {
			return fmt.Sprintf("%s+%d", app.Manifest.Version, app.Manifest.Build), nil
		}
	}
	return "", nil
}

type dxosBuildSource struct {
	Commit        string `json:"commit"`
	AdapterSHA256 string `json:"adapterSha256"`
}

// installedSource 从 DXOS 已安装包内读取业务 commit 与适配层指纹。
func (m *dxosManager) installedSource(ctx context.Context) (dxosBuildSource, error) {
	out, err := m.run(ctx, "", 20*time.Second, "python3", "-c", installedCommitScript)
	if err != nil {
		return dxosBuildSource{}, err
	}
	var source dxosBuildSource
	if err := json.Unmarshal([]byte(strings.TrimSpace(out)), &source); err != nil {
		return dxosBuildSource{}, fmt.Errorf("解析已安装构建来源失败：%w", err)
	}
	return source, nil
}

// readPackageBuildSource 校验 ZIP 内实际写入的来源，而不是相信构建目录或进程内状态。
func readPackageBuildSource(zipPath string) (dxosBuildSource, error) {
	reader, err := zip.OpenReader(zipPath)
	if err != nil {
		return dxosBuildSource{}, err
	}
	defer reader.Close()
	metadata := map[string][]byte{}
	for _, entry := range reader.File {
		if entry.Name != "dxos-build-source.json" && entry.Name != "mcp/lineage.json" && entry.Name != "mcp/mcp.json" {
			continue
		}
		if _, duplicate := metadata[entry.Name]; duplicate {
			return dxosBuildSource{}, fmt.Errorf("ZIP 元数据重复：%s", entry.Name)
		}
		file, err := entry.Open()
		if err != nil {
			return dxosBuildSource{}, err
		}
		data, err := io.ReadAll(io.LimitReader(file, (1<<20)+1))
		_ = file.Close()
		if err != nil {
			return dxosBuildSource{}, err
		}
		if len(data) > 1<<20 {
			return dxosBuildSource{}, fmt.Errorf("ZIP 元数据过大：%s", entry.Name)
		}
		metadata[entry.Name] = data
	}
	var lineage struct {
		Lineage string `json:"lineage"`
	}
	if err := json.Unmarshal(metadata["mcp/lineage.json"], &lineage); err != nil || lineage.Lineage != "main" {
		return dxosBuildSource{}, errors.New("安装包缺少 main lineage 或属于 dev，拒绝在线安装")
	}
	var manifest struct {
		Servers map[string]struct {
			Env map[string]string `json:"env"`
		} `json:"mcpServers"`
	}
	if err := json.Unmarshal(metadata["mcp/mcp.json"], &manifest); err != nil || manifest.Servers[connectorID].Env["YINGCE_SOURCE_LINEAGE"] != "main" {
		return dxosBuildSource{}, errors.New("安装包连接器源码线与 main 不一致，拒绝在线安装")
	}
	var source dxosBuildSource
	if err := json.Unmarshal(metadata["dxos-build-source.json"], &source); err != nil {
		return dxosBuildSource{}, fmt.Errorf("ZIP 构建来源缺失或无效：%w", err)
	}
	return source, nil
}

// adapterFingerprint 与 dxos-app/build.py 的 adapter_sha256 使用同一组文件和
// 同一编码：路径、NUL、原始字节、NUL。这样业务 commit 不变时，仅更新适配层
// 也能被检查更新发现，而不是把旧 dxos-bootstrap 永远当成最新。
func adapterFingerprint(appDir string) (string, error) {
	paths := make([]string, 0, 16)
	for _, name := range []string{"build.py", "build-backend.py", "rebuild.py", "agent.tools.json"} {
		path := filepath.Join(appDir, name)
		info, err := os.Stat(path)
		if err != nil {
			return "", fmt.Errorf("缺少 %s：%w", path, err)
		}
		if !info.Mode().IsRegular() {
			return "", fmt.Errorf("%s 不是普通文件", path)
		}
		paths = append(paths, path)
	}
	for _, name := range []string{"assets", "mcp"} {
		root := filepath.Join(appDir, name)
		err := filepath.Walk(root, func(path string, info os.FileInfo, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if info.IsDir() {
				if info.Name() == "__pycache__" {
					return filepath.SkipDir
				}
				return nil
			}
			if !info.Mode().IsRegular() || info.Name() == ".DS_Store" || strings.HasSuffix(info.Name(), ".pyc") {
				return nil
			}
			paths = append(paths, path)
			return nil
		})
		if err != nil {
			return "", fmt.Errorf("读取适配层目录 %s 失败：%w", root, err)
		}
	}
	sort.Slice(paths, func(i, j int) bool {
		left, _ := filepath.Rel(appDir, paths[i])
		right, _ := filepath.Rel(appDir, paths[j])
		return filepath.ToSlash(left) < filepath.ToSlash(right)
	})
	hasher := sha256.New()
	for _, path := range paths {
		relative, err := filepath.Rel(appDir, path)
		if err != nil {
			return "", err
		}
		if _, err := hasher.Write([]byte(filepath.ToSlash(relative))); err != nil {
			return "", err
		}
		if _, err := hasher.Write([]byte{0}); err != nil {
			return "", err
		}
		file, err := os.Open(path)
		if err != nil {
			return "", err
		}
		_, copyErr := io.Copy(hasher, file)
		closeErr := file.Close()
		if copyErr != nil {
			return "", copyErr
		}
		if closeErr != nil {
			return "", closeErr
		}
		if _, err := hasher.Write([]byte{0}); err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}

// installPackage 通过 DXOS 本地导入接口覆盖安装。
//
// 120 MB 的包上传 + 解压校验偶发失败（DXOS 侧超时或连接被重置），这类失败重放一次通常就过。
// 重试只针对导入接口本身；导入成功后版本是否正确由 waitInstalled 严格校验。
func (m *dxosManager) installPackage(ctx context.Context, zipPath string) error {
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			m.setPhase(hostupdate.PhaseSwitching, "导入失败，5 秒后重试一次")
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(5 * time.Second):
			}
		}
		if err := m.installPackageOnce(ctx, zipPath); err != nil {
			lastErr = err
			continue
		}
		return nil
	}
	return lastErr
}

func (m *dxosManager) installPackageOnce(ctx context.Context, zipPath string) error {
	info, err := os.Stat(zipPath)
	if err != nil {
		return err
	}
	// 会话可能在任何时刻过期（DXOS 重启、用户重登）。上传失败后必须能重来一次，
	// 所以要重新打开文件、重建 pipe，而不是复用已经被读空的 body。
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			m.mu.Lock()
			m.dxosCookie = ""
			m.mu.Unlock()
		}
		err := m.uploadPackage(ctx, zipPath, info.Size())
		if err == nil {
			return nil
		}
		lastErr = err
		if !isDXOSAuthError(err) {
			return err
		}
	}
	return lastErr
}

func isDXOSAuthError(err error) bool {
	return err != nil && strings.Contains(err.Error(), "HTTP 401")
}

func (m *dxosManager) uploadPackage(ctx context.Context, zipPath string, size int64) error {
	file, err := os.Open(zipPath)
	if err != nil {
		return err
	}
	defer file.Close()

	// 必须流式上传：122 MB 的包整块读进内存再组 multipart，会被截断成
	// "Unexpected end of form"。io.Pipe 边写边发，长度未知时 net/http 走 chunked。
	body, writer := io.Pipe()
	multipartWriter := multipart.NewWriter(writer)
	go func() {
		_, copyErr := func() (int64, error) {
			part, partErr := multipartWriter.CreateFormFile("package", filepath.Base(zipPath))
			if partErr != nil {
				return 0, partErr
			}
			return io.Copy(part, file)
		}()
		if copyErr == nil {
			copyErr = multipartWriter.Close()
		} else {
			_ = multipartWriter.Close()
		}
		_ = writer.CloseWithError(copyErr)
	}()

	cookie, err := m.dxosLogin(ctx)
	if err != nil {
		_ = body.CloseWithError(err)
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, m.config.DXOSBaseURL+"/api/market/developer-apps/import", body)
	if err != nil {
		_ = body.CloseWithError(err)
		return err
	}
	request.Header.Set("Cookie", cookie)
	request.Header.Set("Content-Type", multipartWriter.FormDataContentType())
	// 包较大，放宽超时；小机器边压边传可能超过默认的 5 分钟。
	response, err := (&http.Client{Timeout: 20 * time.Minute}).Do(request)
	if err != nil {
		return fmt.Errorf("上传安装包失败（%.1f MB）：%w", float64(size)/(1<<20), err)
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(response.Body, 4<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("DXOS 返回 HTTP %d：%s", response.StatusCode, strings.TrimSpace(tail(string(data), 800)))
	}
	return nil
}

// stopBackend 先持久停用连接器，再停掉后端和连接器监听进程。
//
// 只杀后端不够：DXOS 连接器会在几秒内把后端重新拉起。恢复数据目录期间必须让
// 1724/1744 两个端口都保持空闲，否则 SQLite 的 WAL 或连接器重建 Agent runtime
// 都会再次改写刚恢复的文件。停不掉时中止回退，不能带着写入风险继续。
func (m *dxosManager) stopBackend(ctx context.Context) error {
	if err := m.setConnectorEnabled(ctx, false); err != nil {
		return fmt.Errorf("停用影策连接器失败：%w", err)
	}

	pids, err := m.runningBackendPIDs(ctx)
	if err != nil {
		return err
	}
	for _, pid := range pids {
		_, _ = m.run(ctx, "", 10*time.Second, "kill", "-TERM", strconv.Itoa(pid))
	}
	if err := m.waitBackendStopped(ctx, 30*time.Second); err != nil {
		remaining, listErr := m.runningBackendPIDs(ctx)
		if listErr != nil {
			return err
		}
		for _, pid := range remaining {
			_, _ = m.run(ctx, "", 10*time.Second, "kill", "-KILL", strconv.Itoa(pid))
		}
		if killErr := m.waitBackendStopped(ctx, 10*time.Second); killErr != nil {
			return fmt.Errorf("后端或连接器未能在限时内退出：%w", killErr)
		}
	}
	return nil
}

func (m *dxosManager) setConnectorEnabled(ctx context.Context, enabled bool) error {
	body, _ := json.Marshal(map[string]bool{"enabled": enabled})
	_, err := m.dxosRequest(ctx, http.MethodPost, "/api/mcp/servers/"+connectorID+"/enabled", bytes.NewReader(body), "application/json")
	if err != nil {
		state := "启用"
		if !enabled {
			state = "停用"
		}
		return fmt.Errorf("%s连接器失败：%w", state, err)
	}
	return nil
}

func (m *dxosManager) runningBackendPIDs(ctx context.Context) ([]int, error) {
	seen := map[int]bool{}
	addOutput := func(output string) {
		for _, field := range strings.Fields(output) {
			pid, err := strconv.Atoi(field)
			if err == nil && pid > 0 {
				seen[pid] = true
			}
		}
	}

	out, _ := m.run(ctx, "", 10*time.Second, "pgrep", "-f", "source/mcp/yingce-backend.exe")
	addOutput(out)
	for _, port := range []string{"1724", "1744"} {
		out, _ := m.run(ctx, "", 10*time.Second, "lsof", "-nP", "-tiTCP:"+port, "-sTCP:LISTEN")
		addOutput(out)
	}
	pids := make([]int, 0, len(seen))
	for pid := range seen {
		pids = append(pids, pid)
	}
	sort.Ints(pids)
	return pids, nil
}

func (m *dxosManager) waitBackendStopped(ctx context.Context, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		pids, err := m.runningBackendPIDs(ctx)
		if err != nil {
			return err
		}
		if len(pids) == 0 {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("仍有进程监听影策端口或后端未退出：%v", pids)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
	}
}

// resumeConnector 在应用回退完成后重新启用连接器，并确认旧后端真正健康。
// 持久停用状态下 refresh 不会自动启动连接器，所以 enabled=true 必须先于 refresh。
func (m *dxosManager) resumeConnector(ctx context.Context, expectedVersion string) error {
	if err := m.setConnectorEnabled(ctx, true); err != nil {
		return err
	}
	var refreshErr error
	if err := m.refreshConnector(ctx); err != nil {
		refreshErr = err
	}

	deadline := time.Now().Add(3 * time.Minute)
	var lastDetail string
	for time.Now().Before(deadline) {
		_, runningVersion, err := m.runningCommit(ctx)
		switch {
		case err == nil && sameAppVersion(expectedVersion, runningVersion):
			return nil
		case err != nil:
			lastDetail = "等待后端启动：" + err.Error()
		case expectedVersion != "":
			lastDetail = fmt.Sprintf("等待后端切换版本：当前 %s，期望 %s", runningVersion, expectedVersion)
		default:
			lastDetail = "等待后端健康检查"
		}
		m.setPhase(hostupdate.PhaseRollingBack, lastDetail)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(3 * time.Second):
		}
	}
	if refreshErr != nil {
		return fmt.Errorf("连接器已启用但刷新失败（%s），%s", refreshErr, lastDetail)
	}
	return fmt.Errorf("连接器已启用，但后端在 3 分钟内未恢复：%s", lastDetail)
}

func sameAppVersion(expected, actual string) bool {
	normalize := func(value string) string {
		value = strings.TrimPrefix(strings.TrimSpace(value), "v")
		// DXOS maps the fourth version component to SemVer build metadata.
		parts := strings.Split(value, "+")
		if len(parts) >= 3 && regexp.MustCompile(`^\d+\.\d+\.\d+$`).MatchString(parts[0]) && regexp.MustCompile(`^\d+$`).MatchString(parts[1]) {
			return parts[0] + "." + parts[1]
		}
		if index := strings.IndexByte(value, '+'); index >= 0 {
			value = value[:index]
		}
		return value
	}
	expected, actual = normalize(expected), normalize(actual)
	return expected == "" || (actual != "" && expected == actual)
}

// rollbackDXOSApp 让 DXOS 回退到上一个历史版本。
func (m *dxosManager) rollbackDXOSApp(ctx context.Context, expected string) error {
	data, err := m.dxosRequest(ctx, http.MethodGet, "/api/market/developer-apps/"+appID+"/history", nil, "")
	if err != nil {
		return err
	}
	var payload struct {
		History []struct {
			HistoryID string `json:"historyId"`
			Version   string `json:"version"`
			Build     int64  `json:"build"`
		} `json:"history"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return fmt.Errorf("解析历史版本失败：%w", err)
	}
	if len(payload.History) == 0 {
		return errors.New("DXOS 没有可用历史版本")
	}
	// 只回退到「最近一次被替换下来的版本」；历史里若是更早的包，宁可报错也不乱退。
	if target := strings.TrimSpace(expected); target != "" {
		actual := fmt.Sprintf("%s+%d", payload.History[0].Version, payload.History[0].Build)
		if actual != target {
			return fmt.Errorf("DXOS 最新历史版本是 %s，不是待回退的 %s，已中止回退", actual, target)
		}
	}
	body, _ := json.Marshal(map[string]string{"historyId": payload.History[0].HistoryID})
	_, err = m.dxosRequest(ctx, http.MethodPost, "/api/market/developer-apps/"+appID+"/rollback", bytes.NewReader(body), "application/json")
	return err
}

// runningCommit 读取影策后端 /api/health/ready 报告的构建来源。
//
// 只核对安装包里的 dxos-build-source.json 不够：DXOS 重装后连接器可能接管仍在运行的
// 旧后端进程，磁盘上换了新包、实际跑的还是旧二进制。健康接口才是真实运行版本。
func (m *dxosManager) runningCommit(ctx context.Context) (string, string, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, m.config.BackendURL+"/api/health/ready", nil)
	if err != nil {
		return "", "", err
	}
	response, err := (&http.Client{Timeout: 8 * time.Second}).Do(request)
	if err != nil {
		return "", "", fmt.Errorf("连接影策后端失败：%w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", "", fmt.Errorf("影策后端健康检查返回 HTTP %d", response.StatusCode)
	}
	var payload struct {
		Data struct {
			Running bool `json:"ready"`
			Build   struct {
				Version string `json:"version"`
				Commit  string `json:"commit"`
			} `json:"build"`
		} `json:"data"`
	}
	if err := json.NewDecoder(response.Body).Decode(&payload); err != nil {
		return "", "", fmt.Errorf("解析后端健康信息失败：%w", err)
	}
	if !payload.Data.Running {
		return "", "", errors.New("影策后端尚未就绪")
	}
	return payload.Data.Build.Commit, payload.Data.Build.Version, nil
}

// waitInstalled 轮询直到安装包的业务 commit、适配层指纹和运行中的后端都切到目标。
func (m *dxosManager) waitInstalled(ctx context.Context, commit, adapterSHA string) (string, error) {
	deadline := time.Now().Add(10 * time.Minute)
	var lastDetail string
	connectorRefreshed := false
	for time.Now().Before(deadline) {
		packaged, packageErr := m.installedSource(ctx)
		running, _, runErr := m.runningCommit(ctx)
		switch {
		case packageErr != nil:
			lastDetail = "等待 DXOS 写入新安装包：" + packageErr.Error()
		case !sameCommit(commit, packaged.Commit):
			lastDetail = "等待 DXOS 导入新安装包"
		case !sameDigest(adapterSHA, packaged.AdapterSHA256):
			lastDetail = "等待 DXOS 导入新的适配层"
		case !connectorRefreshed:
			// 安装包已换新但连接器还可能接管旧进程：先重连一次，确保 mcp/server.js 也换新。
			if err := m.refreshConnector(ctx); err == nil {
				connectorRefreshed = true
				lastDetail = "安装包已更新，已重连连接器"
			} else {
				lastDetail = "重连连接器失败，等待后端重启：" + err.Error()
			}
		case runErr != nil:
			lastDetail = "等待后端重启：" + runErr.Error()
		case !sameCommit(commit, running):
			lastDetail = fmt.Sprintf("等待后端切换到 %s（当前 %s）", short(commit), short(running))
		default:
			version, err := m.dxosInstalledApp(ctx)
			if err == nil && version != "" {
				return version, nil
			}
			lastDetail = "等待 DXOS 刷新应用清单"
		}
		m.setPhase(hostupdate.PhaseVerifying, lastDetail)
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(4 * time.Second):
		}
	}
	return "", fmt.Errorf("DXOS 在 10 分钟内未切换到新版本（%s）", lastDetail)
}

// refreshConnector 让 DXOS 重启影策本地连接器，从而拉起新包里的后端。
func (m *dxosManager) refreshConnector(ctx context.Context) error {
	_, err := m.dxosRequest(ctx, http.MethodPost, "/api/mcp/servers/"+connectorID+"/refresh", nil, "")
	return err
}

const installedCommitScript = `
import json,glob,os
# DXOS 在 data/developer-apps/index.json 里记录每个已装应用的 storagePath，
# 包内的 dxos-build-source.json 才是这份安装的真实构建来源。
bases=sorted(glob.glob(os.path.expanduser('~/DXOS/DXOS-Portable-*/data')),reverse=True)
if os.environ.get('DXOS_DATA_DIR'):
    bases.insert(0,os.environ['DXOS_DATA_DIR'])
for base in bases:
    index=os.path.join(base,'developer-apps','index.json')
    try:
        apps=json.load(open(index))
    except Exception:
        continue
    for app in apps if isinstance(apps,list) else []:
        if not isinstance(app,dict) or app.get('id')!='dev-yingce-main':
            continue
        storage=app.get('storagePath') or ''
        if not storage:
            continue
        source=os.path.join(base,'developer-apps',storage,'source','dxos-build-source.json')
        try:
            payload=json.load(open(source))
            print(json.dumps({'commit':payload.get('commit',''),'adapterSha256':payload.get('adapterSha256','')}))
        except Exception:
            print('{}')
        raise SystemExit
print('{}')
`

// ---------------- 备份 ----------------

func (m *dxosManager) createBackup(version string) (hostupdate.Backup, error) {
	now := time.Now().UTC()
	id := "backup-" + now.Format("20060102-150405")
	path := filepath.Join(m.config.BackupDir, id+".zip")
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return hostupdate.Backup{}, err
	}
	hasher := sha256.New()
	archive := zip.NewWriter(io.MultiWriter(file, hasher))
	metadata, _ := json.MarshalIndent(map[string]any{"id": id, "version": version, "createdAt": now, "format": 1}, "", "  ")
	if err := writeZipBytes(archive, "metadata.json", metadata); err != nil {
		return hostupdate.Backup{}, err
	}
	dataDir, err := m.dxosDataDir()
	if err != nil {
		return hostupdate.Backup{}, err
	}
	entry, err := archive.CreateHeader(&zip.FileHeader{Name: "dxos-data.tar", Method: zip.Store})
	if err != nil {
		return hostupdate.Backup{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	if out, err := m.runTo(ctx, "", 30*time.Minute, entry, "tar", "-C", dataDir, "-cf", "-", "."); err != nil {
		return hostupdate.Backup{}, fmt.Errorf("备份数据目录失败：%s", tail(out, 600))
	}
	if err := archive.Close(); err != nil {
		return hostupdate.Backup{}, err
	}
	_ = file.Sync()
	if err := file.Close(); err != nil {
		return hostupdate.Backup{}, err
	}
	stat, err := os.Stat(path)
	if err != nil {
		return hostupdate.Backup{}, err
	}
	return hostupdate.Backup{ID: id, Path: path, Checksum: "sha256:" + hex.EncodeToString(hasher.Sum(nil)), Size: stat.Size(), CreatedAt: now, Version: version}, nil
}

// pruneBackups 保留最近 keep 份备份，删除更早的。
//
// 只删本更新器自己生成的 backup-*.zip；删除失败不阻断更新（磁盘告警已由 preflight 兜底）。
func (m *dxosManager) pruneBackups(keep int) {
	entries, err := filepath.Glob(filepath.Join(m.config.BackupDir, "backup-*.zip"))
	if err != nil || len(entries) <= keep {
		return
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i] > entries[j] })
	for _, path := range entries[keep:] {
		if m.status.LastBackup != nil && m.status.LastBackup.Path == path {
			continue
		}
		_ = os.Remove(path)
	}
}

func (m *dxosManager) restoreBackup(ctx context.Context, backup hostupdate.Backup) (string, error) {
	dataDir, err := m.dxosDataDir()
	if err != nil {
		return "", err
	}
	return m.restoreBackupTo(ctx, backup, dataDir)
}

// restoreBackupTo 在同一文件系统里解压并校验备份，最后用两次 rename 原子切换。
// 切换成功后旧数据目录会保留为隐藏的隔离目录；只有旧版本健康验证通过后才可人工清理。
func (m *dxosManager) restoreBackupTo(ctx context.Context, backup hostupdate.Backup, dataDir string) (isolatedPath string, err error) {
	if err := verifyBackupArchive(backup); err != nil {
		return "", err
	}
	dataInfo, err := os.Stat(dataDir)
	if err != nil {
		return "", fmt.Errorf("检查当前数据目录失败：%w", err)
	}
	if !dataInfo.IsDir() {
		return "", fmt.Errorf("当前数据路径不是目录：%s", dataDir)
	}
	parent := filepath.Dir(dataDir)
	staging, err := os.MkdirTemp(parent, "."+filepath.Base(dataDir)+"-restore-"+safePathComponent(backup.ID)+"-")
	if err != nil {
		return "", fmt.Errorf("创建恢复暂存目录失败：%w", err)
	}
	defer os.RemoveAll(staging)

	reader, err := zip.OpenReader(backup.Path)
	if err != nil {
		return "", fmt.Errorf("打开备份失败：%w", err)
	}
	defer reader.Close()
	var dataEntry *zip.File
	for _, entry := range reader.File {
		if entry.Name != "dxos-data.tar" {
			continue
		}
		if dataEntry != nil {
			return "", errors.New("备份包含多个数据目录归档，拒绝恢复")
		}
		dataEntry = entry
	}
	if dataEntry == nil {
		return "", errors.New("备份缺少数据目录")
	}
	data, err := dataEntry.Open()
	if err != nil {
		return "", fmt.Errorf("读取备份数据目录失败：%w", err)
	}
	defer data.Close()
	if out, err := m.runStdin(ctx, "", 30*time.Minute, data, "tar", "-xpf", "-", "-C", staging); err != nil {
		return "", fmt.Errorf("解压备份数据目录失败：%s", tail(out, 600))
	}
	if err := normalizeOwner(staging); err != nil {
		return "", fmt.Errorf("修正恢复文件所有者失败：%w", err)
	}
	if err := m.validateRestoredData(ctx, staging); err != nil {
		return "", err
	}
	if err := os.Chmod(staging, dataInfo.Mode().Perm()); err != nil {
		return "", fmt.Errorf("设置恢复目录权限失败：%w", err)
	}
	return swapDataDirectory(dataDir, staging, backup.ID)
}

func verifyBackupArchive(backup hostupdate.Backup) error {
	info, err := os.Stat(backup.Path)
	if err != nil {
		return fmt.Errorf("检查备份文件失败：%w", err)
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("备份路径不是普通文件：%s", backup.Path)
	}
	if backup.Size > 0 && info.Size() != backup.Size {
		return fmt.Errorf("备份大小不匹配：记录 %d 字节，实际 %d 字节", backup.Size, info.Size())
	}
	expected := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(backup.Checksum)), "sha256:")
	if len(expected) != sha256.Size*2 {
		return errors.New("备份缺少有效的 SHA-256 校验值")
	}
	if _, err := hex.DecodeString(expected); err != nil {
		return fmt.Errorf("备份 SHA-256 校验值格式错误：%w", err)
	}
	file, err := os.Open(backup.Path)
	if err != nil {
		return err
	}
	defer file.Close()
	hasher := sha256.New()
	if _, err := io.Copy(hasher, file); err != nil {
		return fmt.Errorf("计算备份校验值失败：%w", err)
	}
	actual := hex.EncodeToString(hasher.Sum(nil))
	if !strings.EqualFold(actual, expected) {
		return fmt.Errorf("备份 SHA-256 校验失败：记录 %s，实际 %s", expected, actual)
	}
	return nil
}

func (m *dxosManager) validateRestoredData(ctx context.Context, staging string) error {
	dbPath := filepath.Join(staging, "open_ai_canvas.db")
	info, err := os.Stat(dbPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return fmt.Errorf("备份缺少有效的 SQLite 数据库：%s", dbPath)
	}
	for _, name := range []string{"resources"} {
		info, err := os.Stat(filepath.Join(staging, name))
		if err != nil || !info.IsDir() {
			return fmt.Errorf("备份缺少关键目录：%s", name)
		}
	}
	out, err := m.run(ctx, "", 2*time.Minute, "sqlite3", dbPath, "PRAGMA integrity_check;")
	if err != nil {
		return fmt.Errorf("SQLite 完整性检查失败：%s", tail(out, 600))
	}
	if result := strings.TrimSpace(out); result != "ok" {
		return fmt.Errorf("SQLite 完整性检查未通过：%s", tail(result, 600))
	}
	return nil
}

func normalizeOwner(root string) error {
	uid, gid := os.Geteuid(), os.Getegid()
	return filepath.Walk(root, func(path string, _ os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if err := os.Lchown(path, uid, gid); err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
		return nil
	})
}

// swapDataDirectory 通过同父目录 rename 原子替换数据目录。第二次 rename 失败时会
// 立即把原目录移回，调用方仍可使用原数据；成功时隔离目录必须保留。
func swapDataDirectory(dataDir, staging, backupID string) (string, error) {
	isolatedPath, err := uniqueIsolatedPath(dataDir, backupID)
	if err != nil {
		return "", err
	}
	if err := os.Rename(dataDir, isolatedPath); err != nil {
		return "", fmt.Errorf("隔离当前数据目录失败：%w", err)
	}
	if err := os.Rename(staging, dataDir); err != nil {
		if restoreErr := os.Rename(isolatedPath, dataDir); restoreErr != nil {
			return isolatedPath, fmt.Errorf("启用恢复目录失败（%w），且原目录自动移回失败（%v）；原目录保留在 %s", err, restoreErr, isolatedPath)
		}
		return "", fmt.Errorf("启用恢复目录失败：%w", err)
	}
	return isolatedPath, nil
}

func uniqueIsolatedPath(dataDir, backupID string) (string, error) {
	parent := filepath.Dir(dataDir)
	stamp := time.Now().UTC().Format("20060102-150405")
	prefix := "." + filepath.Base(dataDir) + "-isolated-" + safePathComponent(backupID) + "-" + stamp
	for index := 0; index < 1000; index++ {
		candidate := filepath.Join(parent, prefix)
		if index > 0 {
			candidate += "-" + strconv.Itoa(index)
		}
		if _, err := os.Lstat(candidate); errors.Is(err, os.ErrNotExist) {
			return candidate, nil
		} else if err != nil {
			return "", err
		}
	}
	return "", errors.New("无法生成唯一的数据隔离目录名")
}

func safePathComponent(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "backup"
	}
	return strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_', r == '.':
			return r
		default:
			return '-'
		}
	}, value)
}

// dxosDataDir 是影策在 DXOS 里的数据目录（在安装包之外，升级不会清空）。
func (m *dxosManager) dxosDataDir() (string, error) {
	out, err := m.run(context.Background(), "", 10*time.Second, "python3", "-c", dxosDataDirScript)
	if err != nil {
		return "", fmt.Errorf("定位 DXOS 数据目录失败：%s", strings.TrimSpace(out))
	}
	dir := strings.TrimSpace(out)
	if dir == "" {
		return "", errors.New("DXOS 数据目录为空")
	}
	return dir, nil
}

const dxosDataDirScript = `
import json,glob,os
cands=[os.environ.get('DXOS_DATA_DIR','')]
cands+=sorted(glob.glob(os.path.expanduser('~/DXOS/DXOS-Portable-*/data')),reverse=True)
for base in cands:
    if not base: continue
    try:
        items=json.load(open(os.path.join(base,'mcp.json')))
    except Exception:
        continue
    for item in items:
        if item.get('id')=='yingce-local':
            print(item.get('env',{}).get('YINGCE_DATA_DIR',''))
            raise SystemExit
print('')
`

// ---------------- 工具 ----------------

func (m *dxosManager) checkDisk() error {
	out, err := m.run(context.Background(), "", 20*time.Second, "df", "-Pk", m.config.SourceDir)
	if err != nil {
		return nil
	}
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) < 2 {
		return nil
	}
	fields := strings.Fields(lines[len(lines)-1])
	if len(fields) < 4 {
		return nil
	}
	availableKB, convErr := strconv.ParseInt(fields[3], 10, 64)
	if convErr != nil {
		return nil
	}
	if availableKB < 4<<20 {
		return fmt.Errorf("磁盘可用空间不足 4 GiB：当前 %.1f GiB", float64(availableKB)/(1<<20))
	}
	return nil
}

func (m *dxosManager) git(ctx context.Context, dir string, args ...string) (string, error) {
	return m.run(ctx, dir, 2*time.Minute, "git", args...)
}

func (m *dxosManager) run(ctx context.Context, dir string, timeout time.Duration, name string, args ...string) (string, error) {
	var buffer bytes.Buffer
	stderr, err := m.runTo(ctx, dir, timeout, &buffer, name, args...)
	if err != nil {
		return joinCommandOutput(buffer.String(), stderr), err
	}
	return buffer.String(), err
}

func (m *dxosManager) runEnv(ctx context.Context, dir string, timeout time.Duration, extraEnv []string, name string, args ...string) (string, error) {
	var buffer bytes.Buffer
	stderr, err := m.runToEnv(ctx, dir, timeout, &buffer, extraEnv, name, args...)
	if err != nil {
		return joinCommandOutput(buffer.String(), stderr), err
	}
	return buffer.String(), err
}

func joinCommandOutput(stdout, stderr string) string {
	stdout = strings.TrimSpace(stdout)
	stderr = strings.TrimSpace(stderr)
	switch {
	case stdout == "":
		return stderr
	case stderr == "":
		return stdout
	default:
		return stdout + "\n" + stderr
	}
}

func (m *dxosManager) runToEnv(ctx context.Context, dir string, timeout time.Duration, stdout io.Writer, extraEnv []string, name string, args ...string) (string, error) {
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	command := exec.CommandContext(runCtx, name, args...)
	command.Dir = dir
	command.Env = append(append(os.Environ(), m.baseEnv()...), extraEnv...)
	var stderr bytes.Buffer
	if stdout != nil {
		command.Stdout = stdout
	}
	command.Stderr = &stderr
	err := command.Run()
	return stderr.String(), err
}

func (m *dxosManager) baseEnv() []string {
	paths := []string{"/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"}
	if home, err := os.UserHomeDir(); err == nil {
		paths = append(paths, filepath.Join(home, ".docker", "bin"), filepath.Join(home, ".local", "toolchains", "go", "bin"))
	}
	return []string{
		"PATH=" + strings.Join(paths, ":"),
		"GIT_TERMINAL_PROMPT=0",
		"GIT_ASKPASS=/bin/true",
		"GIT_SSH_COMMAND=ssh -o BatchMode=yes",
	}
}

func (m *dxosManager) runTo(ctx context.Context, dir string, timeout time.Duration, stdout io.Writer, name string, args ...string) (string, error) {
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	command := exec.CommandContext(runCtx, name, args...)
	command.Dir = dir
	command.Env = append(os.Environ(), m.baseEnv()...)
	var stderr bytes.Buffer
	if stdout != nil {
		command.Stdout = stdout
	}
	command.Stderr = &stderr
	err := command.Run()
	return stderr.String(), err
}

func (m *dxosManager) runStdin(ctx context.Context, dir string, timeout time.Duration, stdin io.Reader, name string, args ...string) (string, error) {
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	command := exec.CommandContext(runCtx, name, args...)
	command.Dir = dir
	command.Env = append(os.Environ(), "PATH="+strings.Join([]string{"/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"}, ":"))
	command.Stdin = stdin
	var stderr bytes.Buffer
	command.Stderr = &stderr
	err := command.Run()
	return stderr.String(), err
}

func writeZipBytes(archive *zip.Writer, name string, data []byte) error {
	entry, err := archive.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate})
	if err != nil {
		return err
	}
	_, err = entry.Write(data)
	return err
}

func extractTo(entry *zip.File, path string) error {
	reader, err := entry.Open()
	if err != nil {
		return err
	}
	defer reader.Close()
	file, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(file, reader)
	return err
}

func parseLocalTarget(value string) (commit, version string, err error) {
	value = strings.TrimSpace(value)
	if !strings.HasPrefix(value, "v") {
		return "", "", fmt.Errorf("目标版本格式不正确：%s", value)
	}
	value = strings.TrimPrefix(value, "v")
	index := strings.LastIndex(value, "-")
	if index <= 0 {
		return "", "", fmt.Errorf("目标版本缺少提交后缀：%s", value)
	}
	return value[index+1:], value[:index], nil
}

func sameCommit(left, right string) bool {
	left, right = strings.TrimSpace(left), strings.TrimSpace(right)
	if left == "" || right == "" {
		return false
	}
	return strings.HasPrefix(left, right) || strings.HasPrefix(right, left)
}

func sameDigest(left, right string) bool {
	left, right = strings.ToLower(strings.TrimSpace(left)), strings.ToLower(strings.TrimSpace(right))
	return left != "" && left == right
}

func short(value string) string {
	if len(value) > 7 {
		return value[:7]
	}
	return value
}

func tail(value string, limit int) string {
	value = strings.TrimSpace(value)
	if len(value) <= limit {
		return value
	}
	return value[len(value)-limit:]
}
