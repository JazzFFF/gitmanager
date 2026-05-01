@echo off
setlocal
cd /d %~dp0..
set ROOT_DIR=%CD%

echo [1/4] 安装前端依赖并构建...
call npm --prefix web install
if errorlevel 1 exit /b 1
call npm --prefix web run build
if errorlevel 1 exit /b 1

echo [2/4] 安装后端依赖...
call pip install -r backend_django\requirements.txt
if errorlevel 1 exit /b 1

echo [3/4] 清理旧打包目录...
if exist dist\binary rmdir /s /q dist\binary

echo [4/4] 生成 Windows 二进制...
python -m PyInstaller ^
  --noconfirm ^
  --clean ^
  --onefile ^
  --name HuazeGitManager ^
  --distpath dist\binary ^
  --workpath dist\binary\build ^
  --specpath dist\binary\spec ^
  --add-data "%ROOT_DIR%\web\dist;web\dist" ^
  backend_django\run_binary.py
if errorlevel 1 exit /b 1

echo 打包完成: dist\binary\HuazeGitManager.exe
endlocal
