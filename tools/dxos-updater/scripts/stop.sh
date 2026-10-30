#!/bin/bash
# 停止 DXOS 更新器（不影响 DXOS 与影策本身），下次 start.sh 会重新安装并加载。
set -uo pipefail

LABEL="com.yingce.dxos-updater"
UID_NUM="$(id -u)"
SOCKET="$HOME/.yingce/dxos-updater.sock"

if launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1; then
  launchctl bootout "gui/$UID_NUM/$LABEL"
  echo "已停止 launchd 服务 $LABEL"
else
  echo "launchd 服务 $LABEL 未加载"
fi

# 清理旧版 start.sh 可能留下的手工进程。
PIDS="$(pgrep -f 'dxos-updater$' 2>/dev/null || true)"
if [ -n "$PIDS" ]; then
  kill $PIDS 2>/dev/null || true
  echo "已停止旧版更新器进程 pid $PIDS"
fi

rm -f "$SOCKET"
