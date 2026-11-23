#!/bin/zsh
# 从 fork origin/main 构建 DXOS 安装包，允许 fork 自有提交，只在业务源码上叠加本仓库的 DXOS 适配层。
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE_REF="${DXOS_SOURCE_REF:-origin/main}"
UPSTREAM_REF="${DXOS_UPSTREAM_REF:-upstream/main}"

step() { printf "\n\033[1m== %s ==\033[0m\n" "$1"; }
fail() { echo "错误：$*" >&2; exit 1; }
[[ "$SOURCE_REF" == origin/main && "$UPSTREAM_REF" == upstream/main ]] \
  || fail "main 构建入口仅允许 origin/main 与 upstream/main"

step "1/4 拉取 fork main 与上游"
git fetch origin --prune
git fetch upstream --prune

COMMIT="$(git rev-parse --verify "${SOURCE_REF}^{commit}")"
UPSTREAM_COMMIT="$(git rev-parse --verify "${UPSTREAM_REF}^{commit}")"
AHEAD="$(git rev-list --count "${UPSTREAM_REF}..${SOURCE_REF}")"
BEHIND="$(git rev-list --count "${SOURCE_REF}..${UPSTREAM_REF}")"

VERSION="$(git show "$COMMIT:VERSION" | tr -d '[:space:]')"
echo "业务源码：$SOURCE_REF $VERSION @ ${COMMIT[1,7]}"
echo "上游对照：$UPSTREAM_REF @ ${UPSTREAM_COMMIT[1,7]}（fork 自有 $AHEAD 个提交，落后 $BEHIND 个提交）"

step "2/4 导出 fork main 源码并编译后端"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/yingce-main-build.XXXXXX")"
cleanup() {
  python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)' "$WORK_DIR"
}
trap cleanup EXIT INT TERM HUP
SOURCE_DIR="$WORK_DIR/source"
BACKEND_DIR="$WORK_DIR/backend"
mkdir -p "$SOURCE_DIR" "$BACKEND_DIR"
git archive --format=tar -o "$WORK_DIR/source.tar" "$COMMIT"
tar -C "$SOURCE_DIR" -xf "$WORK_DIR/source.tar"

if [[ -d "$PWD/.local/cache/go-mod" ]]; then
  export GOMODCACHE="$PWD/.local/cache/go-mod"
fi
if [[ -d "$PWD/.local/cache/go-build" ]]; then
  export GOCACHE="$PWD/.local/cache/go-build"
fi
YINGCE_SOURCE_ROOT="$SOURCE_DIR" python3 dxos-app/build-backend.py \
  --output "$BACKEND_DIR/yingce-backend" --commit "$COMMIT"

step "3/4 构建前端并打包 DXOS 应用"
"$PWD/.local/dxos-unregister-stale.sh" >/dev/null 2>&1 \
  || echo "警告：清理 DX OS 陈旧注册未通过，结束后将重试" >&2
python3 dxos-app/rebuild.py \
  --source-root "$SOURCE_DIR" \
  --ref "$SOURCE_REF" \
  --commit "$COMMIT" \
  --lineage main \
  --refresh-deps \
  --package-script "$PWD/dxos-app/build.py" \
  --backend-bin "$BACKEND_DIR/yingce-backend"

step "4/4 校验并列出安装包"
"$PWD/.local/dxos-unregister-stale.sh" >/dev/null 2>&1 \
  || echo "警告：结束清理 DX OS 陈旧注册未通过，请手动复查" >&2
ZIP="$(ls -t output/dxos-app/yingce-main-v*.zip 2>/dev/null | head -1)"
[[ -n "$ZIP" ]] || fail "未找到生成的 DXOS 安装包"
python3 - "$ZIP" "$COMMIT" <<'PY'
import json, sys, zipfile
path, expected = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(path) as bundle:
    metadata = json.loads(bundle.read("dxos-build-source.json"))
    lineage = json.loads(bundle.read("mcp/lineage.json"))
    connector = json.loads(bundle.read("mcp/mcp.json"))
if lineage.get("lineage") != "main" or connector["mcpServers"]["yingce-local"]["env"].get("YINGCE_SOURCE_LINEAGE") != "main":
    raise SystemExit("包内源码线不是 main，拒绝安装")
if metadata.get("commit") != expected:
    raise SystemExit(f"包内源码提交 {metadata.get('commit')} 与目标 {expected} 不一致")
print("包内源码提交：", metadata["commit"])
PY
printf "新安装包：%s\n" "$ZIP"
