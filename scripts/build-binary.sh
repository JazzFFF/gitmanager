#!/usr/bin/env sh
set -e

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR/.."
ROOT_DIR="$(pwd)"

echo "[1/4] 安装前端依赖并构建..."
npm --prefix web install
npm --prefix web run build

echo "[2/4] 安装后端依赖..."
pip install -r backend_django/requirements.txt

echo "[3/4] 清理旧打包目录..."
rm -rf dist/binary

echo "[4/4] 生成 Linux 二进制..."
python -m PyInstaller \
  --noconfirm \
  --clean \
  --onefile \
  --name HuazeGitManager \
  --distpath dist/binary \
  --workpath dist/binary/build \
  --specpath dist/binary/spec \
  --add-data "$ROOT_DIR/web/dist:web/dist" \
  backend_django/run_binary.py

echo "打包完成: dist/binary/HuazeGitManager"
