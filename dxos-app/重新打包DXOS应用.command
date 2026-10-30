#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")/.."

pause() {
  echo ""
  echo "按回车关闭窗口。"
  read -r
}
trap pause EXIT

"$PWD/dxos-app/build-main.sh"
echo ""
echo "DX OS 原生窗口 App ZIP 已生成于 output/dxos-app/。"
