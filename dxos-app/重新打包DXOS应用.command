#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."
# 编到临时目录并显式标注提交：复用 dxos-app/backend-bin 里可能过期的二进制，
# 会打出「新前端 + 旧后端」的混合包。
COMMIT=$(git rev-parse HEAD)
BACKEND_TMP=$(mktemp -d "${TMPDIR:-/tmp}/yingce-backend-build.XXXXXX")
trap 'rm -rf "$BACKEND_TMP"' EXIT
python3 dxos-app/build-backend.py --output "$BACKEND_TMP/yingce-backend" --commit "$COMMIT"
python3 dxos-app/rebuild.py --ref HEAD --commit "$COMMIT" --backend-bin "$BACKEND_TMP/yingce-backend"
echo ""
echo "DX OS 原生窗口 App ZIP 已生成于 output/dxos-app/。按回车关闭窗口。"
read -r
