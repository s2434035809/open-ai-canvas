package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"yingce/local-host-updater/hostupdate"
)

// 桌面启动密码与本地更新会话的冲突
//
// DXOS 只在本机进程拿到桌面凭据、且 desktop_startup_login.require_password=0 时
// 才发管理会话（runtime server/auth.ts 的 desktopAdminLogin 在启用密码时按设计
// 返回 403「桌面启动已启用密码，请使用账号密码登录」）。
//
// 更新器的每个动作——查已安装版本、导入安装包、回退、刷新连接器——都要这个会话，
// 所以用户一旦打开「桌面启动需要密码」，后台一键更新就会全线 403 失败。
//
// 折中：只在真正需要会话的窗口内把该开关临时置 0，窗口一结束立刻还原；
// 进程崩溃时由下次启动的自愈逻辑还原。窗口开合都记进操作日志，不做静默修改。

// desktopPasswordSuspension 记录一次「为更新窗口临时关闭的桌面启动密码」。
// 只要它非空，就说明 auth.db 里的 require_password 被改过、必须还原。
type desktopPasswordSuspension struct {
	DBPath        string    `json:"dbPath"`
	PriorRequired bool      `json:"priorRequired"`
	Reason        string    `json:"reason,omitempty"`
	SuspendedAt   time.Time `json:"suspendedAt"`
}

// desktopAuthDBPath 定位 DXOS 宿主自己的 auth.db（不是影策的数据目录）。
// 便携版可能有多份，取其中带 desktop_startup_login 表的那份；返回空串表示
// 这台机器上找不到，调用方按「无需处理」继续。
func (m *dxosManager) desktopAuthDBPath(ctx context.Context) (string, error) {
	var candidates []string
	if explicit := strings.TrimSpace(os.Getenv("DXOS_AUTH_DB")); explicit != "" {
		candidates = append(candidates, explicit)
	}
	if home, err := os.UserHomeDir(); err == nil {
		if matches, globErr := filepath.Glob(filepath.Join(home, "DXOS", "DXOS-Portable-*", "data", "auth.db")); globErr == nil {
			sort.Sort(sort.Reverse(sort.StringSlice(matches)))
			candidates = append(candidates, matches...)
		}
	}
	var lastErr error
	for _, candidate := range candidates {
		info, statErr := os.Stat(candidate)
		if statErr != nil || info.IsDir() {
			continue
		}
		if _, err := m.readDesktopPasswordRequired(ctx, candidate); err != nil {
			lastErr = err
			continue
		}
		return candidate, nil
	}
	if lastErr != nil {
		return "", lastErr
	}
	return "", nil
}

// readDesktopPasswordRequired 读取桌面启动是否要求密码。
func (m *dxosManager) readDesktopPasswordRequired(ctx context.Context, dbPath string) (bool, error) {
	out, err := m.run(ctx, "", 15*time.Second, "sqlite3", dbPath, "SELECT require_password FROM desktop_startup_login WHERE id=1;")
	if err != nil {
		return false, fmt.Errorf("读取 DXOS 桌面启动设置失败：%s", strings.TrimSpace(tail(out, 300)))
	}
	value := strings.TrimSpace(out)
	if value == "" {
		// 没有这一行 = 用户从没设置过启动账号，DXOS 走内置 admin，不涉及密码。
		return false, nil
	}
	number, convErr := strconv.Atoi(value)
	if convErr != nil {
		return false, fmt.Errorf("DXOS 桌面启动设置无法解析：%q", value)
	}
	return number != 0, nil
}

// writeDesktopPasswordRequired 写入桌面启动设置，并立刻回读确认。
func (m *dxosManager) writeDesktopPasswordRequired(ctx context.Context, dbPath string, required bool) error {
	value := 0
	if required {
		value = 1
	}
	sql := fmt.Sprintf("UPDATE desktop_startup_login SET require_password=%d WHERE id=1;", value)
	if out, err := m.run(ctx, "", 15*time.Second, "sqlite3", dbPath, sql); err != nil {
		return fmt.Errorf("写入 DXOS 桌面启动设置失败：%s", strings.TrimSpace(tail(out, 300)))
	}
	// DXOS 每次请求都重新查库，但改动是否真的落地必须自己确认，不能靠假设。
	current, err := m.readDesktopPasswordRequired(ctx, dbPath)
	if err != nil {
		return err
	}
	if current != required {
		return fmt.Errorf("DXOS 桌面启动设置未按预期生效（期望 require_password=%d）", value)
	}
	return nil
}

// windowLogPhase 选择窗口日志的阶段标签：属于正在进行的操作就挂在该步骤下，
// 否则（进程刚起来、上一次操作的阶段还留在状态里）退回 idle，
// 避免把「还原密码」这种正常动作显示在 failed 步骤下。
func (m *dxosManager) windowLogPhase() hostupdate.Phase {
	switch m.status.Operation.Phase {
	case hostupdate.PhaseChecking, hostupdate.PhaseReady, hostupdate.PhasePreflight,
		hostupdate.PhaseBackingUp, hostupdate.PhasePulling, hostupdate.PhaseSwitching,
		hostupdate.PhaseVerifying, hostupdate.PhaseRollingBack:
		return m.status.Operation.Phase
	}
	return hostupdate.PhaseIdle
}

// suspendDesktopPasswordLocked 在更新窗口内临时关闭桌面启动密码。
//
// 调用方需持有 m.mu。窗口已打开、机器上没有 auth.db、或用户本来就没开密码时直接返回。
func (m *dxosManager) suspendDesktopPasswordLocked(ctx context.Context, reason string) error {
	if m.desktopPassword != nil {
		return nil
	}
	dbPath, err := m.desktopAuthDBPath(ctx)
	if err != nil {
		return err
	}
	if dbPath == "" {
		return nil
	}
	required, err := m.readDesktopPasswordRequired(ctx, dbPath)
	if err != nil {
		return err
	}
	if !required {
		return nil
	}
	if err := m.writeDesktopPasswordRequired(ctx, dbPath, false); err != nil {
		return err
	}
	m.desktopPassword = &desktopPasswordSuspension{
		DBPath:        dbPath,
		PriorRequired: true,
		Reason:        reason,
		SuspendedAt:   time.Now().UTC(),
	}
	m.saveLocked()
	m.logLocked(m.windowLogPhase(), "为"+reason+"临时关闭「桌面启动需要密码」，结束后立即还原")
	return nil
}

// restoreDesktopPasswordLocked 还原桌面启动密码。调用方需持有 m.mu。
//
// 刻意不接收调用方的 ctx：还原不能因为上层请求被取消而跳过。
// 还原失败时保留挂起标记，交给下次启动继续尝试，绝不静默丢掉这个状态。
func (m *dxosManager) restoreDesktopPasswordLocked() error {
	suspension := m.desktopPassword
	if suspension == nil {
		return nil
	}
	if suspension.PriorRequired {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		// 窗口内用户可能自己把密码又打开了：已经是 1 就不用写，少一次无谓改动。
		if required, err := m.readDesktopPasswordRequired(ctx, suspension.DBPath); err == nil && required {
			m.desktopPassword = nil
			m.saveLocked()
			m.logLocked(m.windowLogPhase(), "「桌面启动需要密码」已处于开启状态，无需还原")
			return nil
		}
		if err := m.writeDesktopPasswordRequired(ctx, suspension.DBPath, true); err != nil {
			m.status.Operation.Error = "桌面启动密码未还原，请手动检查：" + err.Error()
			m.logLocked(hostupdate.PhaseManualIntervention, m.status.Operation.Error)
			m.saveLocked()
			return err
		}
	}
	minutes := time.Since(suspension.SuspendedAt).Minutes()
	m.desktopPassword = nil
	m.logLocked(m.windowLogPhase(), fmt.Sprintf("已还原「桌面启动需要密码」（本次临时关闭约 %.1f 分钟）", minutes))
	m.saveLocked()
	return nil
}

// suspendDesktopPassword / restoreDesktopPassword 是不持锁的包装，
// 供不长期持锁的更新主流程使用。
func (m *dxosManager) suspendDesktopPassword(ctx context.Context, reason string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.suspendDesktopPasswordLocked(ctx, reason)
}

func (m *dxosManager) restoreDesktopPassword() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.restoreDesktopPasswordLocked()
}

// recoverDesktopPassword 在进程启动时兜底：上一次窗口没走完就退出（崩溃、被杀、
// 重启电脑）时，auth.db 里的密码可能仍是关闭状态，这里立刻还原。
func (m *dxosManager) recoverDesktopPassword() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.desktopPassword == nil {
		return
	}
	m.logLocked(hostupdate.PhaseManualIntervention, "上次操作未正常结束，正在还原被临时关闭的「桌面启动需要密码」")
	if err := m.restoreDesktopPasswordLocked(); err != nil {
		m.status.Operation.Phase = hostupdate.PhaseManualIntervention
	}
	m.saveLocked()
}
