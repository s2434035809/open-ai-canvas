// Command dxos-updater 是 DXOS 版影策的宿主更新器。
//
// DXOS 里的影策是「ZIP 应用包 + 包内原生后端」，更新必须重新导入安装包。
// 本进程跑在 macOS 宿主机上，监听 unix socket，向包内 backend 暴露与官方
// Host Updater 相同的 HTTP 协议；backend 通过 CANVAS_UPDATER_SOCKET 直接连接。
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"yingce/local-host-updater/hostupdate"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context) error {
	lockPath := env("UPDATER_LOCK_FILE", defaultLockPath())
	if err := os.MkdirAll(filepath.Dir(lockPath), 0o700); err != nil {
		return fmt.Errorf("创建更新器锁目录失败：%w", err)
	}
	lock, err := acquireInstanceLock(lockPath)
	if err != nil {
		return err
	}
	defer lock.Close()

	token := resolveToken()
	manager, err := newDXOSManager()
	if err != nil {
		return err
	}
	server, err := hostupdate.NewServer(manager, token)
	if err != nil {
		return err
	}

	// 默认 unix socket（仅本机、仅当前用户）；设 UPDATER_LISTEN_ADDR 时改走 TCP。
	network, address, socketPath := "unix", "", env("UPDATER_SOCKET", defaultSocketPath())
	if addr := strings.TrimSpace(os.Getenv("UPDATER_LISTEN_ADDR")); addr != "" {
		network, address = "tcp", addr
	}
	if socketPath != "" && network == "unix" {
		if err := os.MkdirAll(filepath.Dir(socketPath), 0o700); err != nil {
			return err
		}
		if err := removeStaleSocket(socketPath); err != nil {
			return err
		}
	}
	listener, err := net.Listen(network, addressFor(network, address, socketPath))
	if err != nil {
		return err
	}
	defer listener.Close()
	var boundSocket os.FileInfo
	if network == "unix" {
		boundSocket, _ = os.Stat(socketPath)
		defer removeOwnedSocket(socketPath, boundSocket)
		// 只有当前用户能连；backend 以同一用户身份运行。
		if err := os.Chmod(socketPath, 0o600); err != nil {
			return err
		}
	}
	httpServer := &http.Server{Handler: server.Handler(), ReadHeaderTimeout: 5 * time.Second}
	serveErr := make(chan error, 1)
	go func() { serveErr <- httpServer.Serve(listener) }()
	if network == "unix" {
		log.Printf("dxos host updater listening on unix://%s", socketPath)
	} else {
		log.Printf("dxos host updater listening on tcp://%s", address)
	}
	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return httpServer.Shutdown(shutdownCtx)
	case err := <-serveErr:
		return err
	}
}

func addressFor(network, address, socketPath string) string {
	if network == "unix" {
		return socketPath
	}
	return address
}

func defaultLockPath() string {
	if dir := strings.TrimSpace(os.Getenv("UPDATER_RUNTIME_DIR")); dir != "" {
		return filepath.Join(dir, "dxos-updater.lock")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(os.TempDir(), "yingce-dxos-updater.lock")
	}
	return filepath.Join(home, ".yingce", "dxos-updater.lock")
}

// acquireInstanceLock 防止 launchd、安装脚本或手工启动同时拉起多个更新器。
// 旧实现没有互斥，两个进程会互相删掉对方刚创建的 socket，最终一方仍持有
// 监听 fd，但文件系统里的 socket 路径已经消失，backend 的检查更新就会失败。
func acquireInstanceLock(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("打开更新器锁文件失败：%w", err)
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		file.Close()
		if errors.Is(err, syscall.EWOULDBLOCK) || errors.Is(err, syscall.EAGAIN) {
			return nil, fmt.Errorf("已有 DXOS 更新器在运行，本次启动退出")
		}
		return nil, fmt.Errorf("获取更新器实例锁失败：%w", err)
	}
	return file, nil
}

func removeStaleSocket(path string) error {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("检查更新器 socket 失败：%w", err)
	}
	if info.Mode()&os.ModeSocket == 0 {
		return fmt.Errorf("更新器 socket 路径已被非 socket 文件占用：%s", path)
	}
	conn, dialErr := net.DialTimeout("unix", path, 500*time.Millisecond)
	if dialErr == nil {
		conn.Close()
		return fmt.Errorf("另一个 DXOS 更新器仍在监听 %s", path)
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("清理失效的更新器 socket 失败：%w", err)
	}
	return nil
}

// removeOwnedSocket 只删除本进程创建的那个 socket。即使旧进程稍后退出，
// 也不会误删新进程已经替换的同名 socket。
func removeOwnedSocket(path string, bound os.FileInfo) {
	if bound == nil {
		return
	}
	current, err := os.Stat(path)
	if err != nil || !os.SameFile(bound, current) {
		return
	}
	_ = os.Remove(path)
}

// resolveToken 优先读 UPDATER_TOKEN，其次读 UPDATER_TOKEN_FILE。
// launchd 的 plist 里不适合写密钥，所以常驻场景把 token 落在 0600 文件里。
func resolveToken() string {
	if token := strings.TrimSpace(os.Getenv("UPDATER_TOKEN")); token != "" {
		return token
	}
	path := strings.TrimSpace(os.Getenv("UPDATER_TOKEN_FILE"))
	if path == "" {
		if home, err := os.UserHomeDir(); err == nil {
			path = filepath.Join(home, ".yingce", "dxos-updater-token")
		}
	}
	if path == "" {
		return ""
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("读取 UPDATER_TOKEN_FILE 失败：%v", err)
		}
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func defaultSocketPath() string {
	if dir := strings.TrimSpace(os.Getenv("UPDATER_RUNTIME_DIR")); dir != "" {
		return filepath.Join(dir, "dxos-updater.sock")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(os.TempDir(), "yingce-dxos-updater.sock")
	}
	return filepath.Join(home, ".yingce", "dxos-updater.sock")
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return fallback
	}
	return parsed
}
