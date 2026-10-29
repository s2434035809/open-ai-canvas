#!/bin/bash
# 把 DXOS 更新器安装成 launchd 常驻服务（登录即启动、崩溃自动重启、重启机器后仍在）。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
LABEL="com.yingce.dxos-updater"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/.local/host-updater/logs"
LOG="$LOG_DIR/dxos-updater.log"
RUNTIME="$HOME/.yingce"

mkdir -p "$LOG_DIR" "$RUNTIME" "$HOME/Library/LaunchAgents"
chmod 700 "$RUNTIME" 2>/dev/null || true

PATH_VALUE="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.docker/bin:$HOME/.local/bin:$HOME/.local/toolchains/go/bin"

cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$HERE/scripts/run-foreground.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$PATH_VALUE</string>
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
  <key>KeepAlive</key>
  <true/>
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

UID_NUM="$(id -u)"
launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST"
launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true

echo "已安装 $LABEL"
echo "  plist : $PLIST"
echo "  日志  : $LOG"
echo "  状态  : launchctl print gui/$UID_NUM/$LABEL"
