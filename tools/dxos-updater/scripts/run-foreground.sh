#!/bin/bash
# launchd 入口：前台运行 DXOS 更新器，不自我 daemonize。
# 进程退出后由 launchd（KeepAlive）负责重启；需要时在这里重新编译。
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="${UPDATER_REPO_DIR:-$(cd "$HERE/../.." && pwd)}"
BIN_DIR="$REPO/.local/bin"
BIN="$BIN_DIR/dxos-updater"
RUNTIME="${UPDATER_RUNTIME_DIR:-$HOME/.yingce}"
SOCKET="${UPDATER_SOCKET:-$RUNTIME/dxos-updater.sock}"
TOKEN_FILE="${UPDATER_TOKEN_FILE:-$RUNTIME/dxos-updater-token}"

mkdir -p "$BIN_DIR" "$RUNTIME"
chmod 700 "$RUNTIME" 2>/dev/null || true

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.docker/bin:$HOME/.local/bin:$HOME/.local/toolchains/go/bin:${PATH:-}"

if [ ! -x "$BIN" ] || [ -n "$(find "$HERE" -maxdepth 2 -name '*.go' -newer "$BIN" -print -quit 2>/dev/null)" ]; then
  GO_BIN="$(command -v go || true)"
  [ -z "$GO_BIN" ] && [ -x "$HOME/.local/toolchains/go/bin/go" ] && GO_BIN="$HOME/.local/toolchains/go/bin/go"
  if [ -z "$GO_BIN" ]; then
    echo "找不到 Go 工具链，无法编译 DXOS 更新器" >&2
    exit 1
  fi
  echo "编译 DXOS 更新器…"
  ( cd "$HERE" && "$GO_BIN" build -o "$BIN" . )
fi

if [ ! -s "$TOKEN_FILE" ] || [ "$(wc -c < "$TOKEN_FILE" | tr -d ' ')" -lt 32 ]; then
  umask 077
  python3 -c 'import secrets;print(secrets.token_hex(32),end="")' > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
  echo "已生成更新器 token：$TOKEN_FILE"
fi

export UPDATER_REPO_DIR="$REPO"
export UPDATER_RUNTIME_DIR="$RUNTIME"
export UPDATER_SOCKET="$SOCKET"
export UPDATER_TOKEN_FILE="$TOKEN_FILE"
unset UPDATER_TOKEN

echo "启动 DXOS 更新器：repo=$REPO socket=$SOCKET"
exec "$BIN"
