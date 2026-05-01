# HuazeGitManager

一个面向本地开发与团队运维场景的 Git 仓库管理工具。  
支持仓库统一管理、批量更新、定时任务、操作日志追踪和互联网仓库批量拉取，前端界面直观，后端能力稳定，可在 Windows/Linux 环境运行。

## 项目亮点

- 仓库统一视图：集中展示本地路径、分支、状态、更新时间、更新结果、磁盘占用等信息
- 更新能力完整：支持单仓库更新、批量更新、定时更新（一次/每天/每周/每月/每 N 天）
- 并发执行：多个仓库可同时执行更新任务，互不干扰
- 细粒度日志：按仓库记录操作步骤、命令、开始/结束时间、成功失败状态与错误原因
- 互联网仓库任务：支持批量拉取远程仓库，提供任务进度、详情、取消、失败重试、历史持久化
- 数据持久化：基于 SQLite，支持从历史 JSON 数据自动迁移
- 跨平台运行：支持开发模式运行，也支持打包为 Windows/Linux 可执行文件

## 技术栈

- 前端：React + Vite
- 后端：Python 3.12 + Django 5.x
- 数据库：SQLite
- 打包：PyInstaller

## 快速开始（开发模式）

### 1) 环境准备

- Node.js 18+
- Python 3.12+
- Git

### 2) 安装依赖

```bash
npm install
npm --prefix web install
pip install -r backend_django/requirements.txt
```

### 3) 启动服务

```bash
npm run dev
```

- 后端默认端口：`8050`
- 前端通过 Vite 代理访问后端 `api`

## 打包为可执行文件（二进制）

### Windows

```bash
npm run build:binary:win
```

产物路径：`dist/binary/HuazeGitManager.exe`

### Linux

```bash
npm run build:binary:linux
```

产物路径：`dist/binary/HuazeGitManager`

## 运行二进制

直接运行生成的可执行文件即可，默认监听 `0.0.0.0:8050`。  
可通过环境变量覆盖：

- `PORT`：服务端口（默认 `8050`）
- `HOST`：监听地址（默认 `0.0.0.0`）

## 数据与配置说明

- 默认数据目录：`data/`
- SQLite 文件：`data/app.db`
- 已在 `.gitignore` 忽略运行时数据库与缓存文件（如 `__pycache__`、`*.pyc`）

## 目录结构

```text
HuazeGitManager/
├─ backend_django/         # Django 后端
├─ web/                    # React 前端
├─ scripts/                # 启动与打包脚本
├─ data/                   # 本地数据目录（运行时生成）
└─ README.md
```

## 常见问题

### 1) 打包失败提示找不到 `web/dist`

请先确保前端已构建成功，或直接使用仓库内打包脚本（已包含前端构建流程）：

- Windows: `scripts/build-binary.bat`
- Linux: `scripts/build-binary.sh`

### 2) 首次运行没有数据

系统会自动初始化 SQLite；如果存在历史 JSON 数据，会在读取时自动迁移。

## 开源与贡献

欢迎在 Gitee 提交 Issue / PR 一起完善项目。

- 建议先提交可复现步骤与预期行为
- PR 请尽量保持单一改动主题，方便评审

## License

当前仓库未明确声明 License。  
如果你准备开源发布，建议补充 `MIT` 或 `Apache-2.0` 等许可证文件。
