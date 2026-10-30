#!/bin/bash
# 把 DXOS 更新器安装成 launchd 常驻服务（登录即启动、定时自愈、重启机器后仍在）。
#
# 说明：仓库通常位于 ~/Documents 下，macOS 的 TCC 会阻止 launchd 进程读取该目录。
# 因此这里把编译好的二进制装到 ~/.local/host-updater/bin（不受 TCC 限制），
# plist 直接以该二进制作为 Program——TCC 主体就是它本身。
# 首次安装后需要在「系统设置 → 隐私与安全性 → 完全磁盘访问」里加入该二进制，
# 否则更新器能启动但读不到仓库（日志会提示 Operation not permitted）。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="${UPDATER_REPO_DIR:-$(cd "$HERE/../.." && pwd)}"
INSTALL_DIR="$HOME/.local/host-updater"
BIN="$INSTALL_DIR/bin/dxos-updater"
LABEL="com.yingce.dxos-updater"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$INSTALL_DIR/logs"
LOG="$LOG_DIR/dxos-updater.log"
RUNTIME="$HOME/.yingce"
UID_NUM="$(id -u)"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.docker/bin:$HOME/.local/bin:$HOME/.local/toolchains/go/bin:${PATH:-}"
GO_BIN="$(command -v go || true)"
if [ -z "$GO_BIN" ]; then
  echo "找不到 Go 工具链，无法编译 DXOS 更新器" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR/bin" "$LOG_DIR" "$RUNTIME" "$HOME/Library/LaunchAgents"
chmod 700 "$RUNTIME" 2>/dev/null || true

echo "编译 DXOS 更新器…"
( cd "$HERE" && "$GO_BIN" build -o "$BIN.tmp" . && mv "$BIN.tmp" "$BIN" && chmod 755 "$BIN" )

if [ ! -s "$RUNTIME/dxos-updater-token" ]; then
  umask 077
  python3 -c 'import secrets;print(secrets.token_hex(32),end="")' > "$RUNTIME/dxos-updater-token"
  chmod 600 "$RUNTIME/dxos-updater-token"
fi

cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>Program</key>
  <string>$BIN</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.docker/bin:$HOME/.local/bin:$HOME/.local/toolchains/go/bin</string>
    <key>UPDATER_REPO_DIR</key>
    <string>$REPO</string>
    <key>UPDATER_RUNTIME_DIR</key>
    <string>$RUNTIME</string>
    <key>UPDATER_SOCKET</key>
    <string>$RUNTIME/dxos-updater.sock</string>
    <key>UPDATER_TOKEN_FILE</key>
    <string>$RUNTIME/dxos-updater-token</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>StartInterval</key>
  <integer>60</integer>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>$LOG</string>
  <key>StandardErrorPath</key>
  <string>$LOG</string>
</dict>
</plist>
PLISTEOF

plutil -lint "$PLIST" >/dev/null

launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
# 旧的手工实例会让新进程拿不到 socket，先停掉。
pkill -f 'dxos-updater$' 2>/dev/null || true
for _ in $(seq 1 20); do pgrep -f 'dxos-updater$' >/dev/null || break; sleep 0.3; done

launchctl bootstrap "gui/$UID_NUM" "$PLIST"
launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true

echo "已安装 $LABEL"
echo "  二进制: $BIN"
echo "  仓库  : $REPO"
echo "  plist : $PLIST"
echo "  日志  : $LOG"
echo
if ! launchctl print "gui/$UID_NUM/$LABEL" 2>/dev/null | grep -q 'state = running'; then
  echo "提示：若日志出现 Operation not permitted，请到「系统设置 → 隐私与安全性 → 完全磁盘访问」"
  echo "      添加并勾选：$BIN"
fi
