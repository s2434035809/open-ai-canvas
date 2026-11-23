#!/bin/bash
# 把 DXOS 更新器安装成 launchd 常驻服务（登录即启动、定时自愈、重启机器后仍在）。
#
# 说明：仓库通常位于 ~/Documents 下，macOS 的 TCC 会阻止 launchd 进程读取该目录。
# 因此安装时会把源码镜像、DXOS 适配层、构建缓存和运行状态同步到
# ~/.yingce/dxos-updater；后台只访问这个运行时目录，不依赖「完全磁盘访问」。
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
WORK="$RUNTIME/dxos-updater"
SOURCE_REPO="$WORK/source.git"
ADAPTER="$WORK/adapter"
CACHE="$WORK/cache"
STATE="$WORK/state"
BACKUP="$WORK/backups"
OUTPUT="$ADAPTER/output/dxos-app"
UID_NUM="$(id -u)"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.docker/bin:$HOME/.local/bin:$HOME/.local/toolchains/go/bin:${PATH:-}"
GO_BIN="$(command -v go || true)"
if [ -z "$GO_BIN" ]; then
  echo "找不到 Go 工具链，无法编译 DXOS 更新器" >&2
  exit 1
fi
if ! command -v rsync >/dev/null 2>&1; then
  echo "找不到 rsync，无法同步 DXOS 适配层" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR/bin" "$LOG_DIR" "$RUNTIME" "$WORK" "$CACHE" "$STATE" "$BACKUP" \
  "$ADAPTER/dxos-app" "$OUTPUT" "$HOME/Library/LaunchAgents"
chmod 700 "$RUNTIME" "$WORK" "$STATE" "$BACKUP" 2>/dev/null || true

github_https_url() {
  case "$1" in
    git@github.com:*) printf 'https://github.com/%s\n' "${1#git@github.com:}" ;;
    ssh://git@github.com/*) printf 'https://github.com/%s\n' "${1#ssh://git@github.com/}" ;;
    *) printf '%s\n' "$1" ;;
  esac
}

ORIGIN_URL="$(git -C "$REPO" remote get-url origin)"
ORIGIN_PUSH_URL="$(git -C "$REPO" remote get-url --push origin)"
UPSTREAM_URL="$(git -C "$REPO" remote get-url upstream)"
REMOTE_ORIGIN="$(github_https_url "$ORIGIN_URL")"
REMOTE_UPSTREAM="$(github_https_url "$UPSTREAM_URL")"
if [[ "$ORIGIN_URL" == DISABLE || "$UPSTREAM_URL" == DISABLE ]]; then
  echo "origin / upstream 远端不可用" >&2
  exit 1
fi

echo "同步后台源码镜像…"
if [ ! -d "$SOURCE_REPO" ]; then
  # 运行时镜像从公开远端独立建立，既不受 Documents/TCC 影响，也不复用可能损坏的本地对象。
  git init --bare "$SOURCE_REPO" >/dev/null
fi
if git -C "$SOURCE_REPO" remote get-url origin >/dev/null 2>&1; then
  git -C "$SOURCE_REPO" remote set-url origin "$REMOTE_ORIGIN"
  git -C "$SOURCE_REPO" remote set-url --push origin "$ORIGIN_PUSH_URL"
else
  git -C "$SOURCE_REPO" remote add origin "$REMOTE_ORIGIN"
  git -C "$SOURCE_REPO" remote set-url --push origin "$ORIGIN_PUSH_URL"
fi
if git -C "$SOURCE_REPO" remote get-url upstream >/dev/null 2>&1; then
  git -C "$SOURCE_REPO" remote set-url upstream "$REMOTE_UPSTREAM"
else
  git -C "$SOURCE_REPO" remote add upstream "$REMOTE_UPSTREAM"
fi
git -C "$SOURCE_REPO" config remote.origin.fetch '+refs/heads/main:refs/remotes/origin/main'
git -C "$SOURCE_REPO" config remote.upstream.fetch '+refs/heads/main:refs/remotes/upstream/main'
git -C "$SOURCE_REPO" config remote.origin.tagOpt --no-tags
git -C "$SOURCE_REPO" config remote.upstream.tagOpt --no-tags
git -C "$SOURCE_REPO" fetch origin --prune --no-tags >/dev/null
git -C "$SOURCE_REPO" fetch upstream --prune --no-tags >/dev/null

echo "同步 DXOS 适配层…"
for file in build.py build-backend.py rebuild.py agent.tools.json; do
  install -m 0644 "$REPO/dxos-app/$file" "$ADAPTER/dxos-app/$file"
done
for dir in assets mcp; do
  mkdir -p "$ADAPTER/dxos-app/$dir"
  rsync -a --delete "$REPO/dxos-app/$dir/" "$ADAPTER/dxos-app/$dir/"
done
mkdir -p "$ADAPTER/.local/dxos-builds" "$OUTPUT"

copy_cache() {
  local name="$1"
  local from="$REPO/.local/cache/$name"
  local to="$CACHE/$name"
  [ -d "$from" ] || return 0
  if [ -d "$to" ] && [ -n "$(find "$to" -mindepth 1 -print -quit 2>/dev/null)" ]; then
    return 0
  fi
  mkdir -p "$to"
  echo "  初始化构建缓存 ${name}（优先使用 APFS 写时复制）…"
  cp -cR "$from/." "$to/" 2>/dev/null || cp -R "$from/." "$to/"
}
copy_cache go-mod
copy_cache go-build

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
    <key>UPDATER_SOURCE_REPO_DIR</key>
    <string>$SOURCE_REPO</string>
    <key>UPDATER_SOURCE_REF</key>
    <string>origin/main</string>
    <key>UPDATER_UPSTREAM_REF</key>
    <string>upstream/main</string>
    <key>UPDATER_ADAPTER_DIR</key>
    <string>$ADAPTER</string>
    <key>UPDATER_CACHE_DIR</key>
    <string>$CACHE</string>
    <key>UPDATER_STATE_DIR</key>
    <string>$STATE</string>
    <key>UPDATER_BACKUP_DIR</key>
    <string>$BACKUP</string>
    <key>UPDATER_OUTPUT_DIR</key>
    <string>$OUTPUT</string>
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

launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
# 旧的手工实例会让新进程拿不到 socket，先停掉。
pkill -f 'dxos-updater$' 2>/dev/null || true
for _ in $(seq 1 20); do pgrep -f 'dxos-updater$' >/dev/null || break; sleep 0.3; done

launchctl bootstrap "gui/$UID_NUM" "$PLIST"
launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true

for _ in $(seq 1 40); do
  [ -S "$RUNTIME/dxos-updater.sock" ] && break
  sleep 0.25
done
if [ ! -S "$RUNTIME/dxos-updater.sock" ]; then
  echo "更新器已安装，但 socket 未就绪；请检查日志：$LOG" >&2
  exit 1
fi

echo "已安装 $LABEL"
echo "  二进制: $BIN"
echo "  源码镜: $SOURCE_REPO"
echo "  适配层: $ADAPTER"
echo "  plist : $PLIST"
echo "  日志  : $LOG"
echo
if ! launchctl print "gui/$UID_NUM/$LABEL" 2>/dev/null | grep -q 'state = running'; then
  echo "提示：请检查日志与运行时目录权限：$LOG"
fi
