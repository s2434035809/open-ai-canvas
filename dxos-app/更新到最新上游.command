#!/bin/zsh
# 一键打包：拉取 fork main，校验纯镜像，编译后端并叠加 DXOS 适配层。
set -euo pipefail
cd "$(dirname "$0")/.."

pause() {
  echo ""
  echo "按回车关闭窗口。"
  read -r
}
trap pause EXIT

"$PWD/dxos-app/build-main.sh"
cat <<'TIP'

接下来在 DX OS 里：
  1. 导入上面这个 ZIP（覆盖升级，数据目录在包外，不会被清空）
  2. Cmd+Q 完全退出 DX OS 再重开（清单是 keep-alive，不彻底退出会继续跑旧代码）
  3. 打开影策，用原账号登录
TIP
