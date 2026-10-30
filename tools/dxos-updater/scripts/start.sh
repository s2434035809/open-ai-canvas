#!/bin/bash
# 安装并启动 DXOS 更新器的 launchd 常驻服务。
# 实际安装逻辑在 install-launchagent.sh；这里保留为稳定的日常入口。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="$HOME/.yingce"
LABEL="com.yingce.dxos-updater"
UID_NUM="$(id -u)"
SOCKET="$RUNTIME/dxos-updater.sock"
TOKEN_FILE="$RUNTIME/dxos-updater-token"

bash "$HERE/scripts/install-launchagent.sh"

if ! launchctl print "gui/$UID_NUM/$LABEL" 2>/dev/null | grep -q 'state = running'; then
  echo "DXOS 更新器未进入 running 状态，请检查：$HOME/.local/host-updater/logs/dxos-updater.log" >&2
  exit 1
fi

TOKEN="$(cat "$TOKEN_FILE")"

probe() {
  curl --noproxy '*' -sS --max-time 3 -H "Authorization: Bearer $TOKEN" \
    --unix-socket "$SOCKET" http://localhost/v1/status >/dev/null 2>&1
}

# launchd 显示 running 时进程可能还没 bind 完 socket，直接 curl 会误报启动失败。
for _ in $(seq 1 40); do
  probe && break
  sleep 0.25
done
if ! STATUS="$(curl --noproxy '*' -sS --max-time 20 -H "Authorization: Bearer $TOKEN" \
  --unix-socket "$SOCKET" http://localhost/v1/status)"; then
  echo "DXOS 更新器未就绪，请检查：$HOME/.local/host-updater/logs/dxos-updater.log" >&2
  exit 1
fi

printf '%s' "$STATUS" | python3 -c '
import json,sys
d=json.load(sys.stdin)
print("当前已安装:", d.get("currentVersion") or "（未读到）")
print("可连接 DXOS:", "是" if d.get("connected") else "否")
print("最近阶段:", (d.get("operation") or {}).get("phase"))
'
