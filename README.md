# HuazeGitManager

一个面向本地开发与团队运维场景的 **Git 代码管理平台**。  
支持仓库盘点、磁盘扫描入库、智能更新、定时任务、任务中心、标签资产、审计日志，可在 Windows/Linux 运行，也可打包为单文件二进制。

## 项目亮点

- **平台壳导航**：左侧导航分区（工作台 / 入库 / 资产 / 运维 / 系统），便于持续扩展
- **仓库工作台**：Git 同步状态（clean/dirty/ahead/behind/diverged）、健康分、收藏置顶、批量操作
- **智能更新**：`ff-only` / `rebase` / `merge` 策略，脏仓保护、可选 stash、失败分类、变更影响摘要
- **磁盘扫描导入**：选择磁盘或目录，自动发现 Git / Gitee 仓库并批量整理入库（任务可持久化）
- **互联网仓库**：单仓同步 + 批量拉取任务（进度、取消、重试、编辑、历史）
- **真实定时调度**：全局间隔开关后台循环 + 单仓六种定时模式（一次/每天/每周/每月/每 N 天/间隔）
- **资产管理**：标签分组、重复仓检测、CSV/JSON 导出、备注/负责人
- **凭证与设置**：访问令牌门禁、代理建议、并发数、最近路径、数据库备份
- **可观测性**：任务中心、操作审计日志、仓库详情（分支切换、工作区、gitignore、远程）
- **跨平台交付**：开发模式 / 单端口托管前端 / PyInstaller 二进制

## 技术栈

- 前端：React + Vite
- 后端：Python 3.12 + Django 5.x + Waitress
- 数据库：SQLite
- 打包：PyInstaller

> 说明：根目录历史 `server/`（Node/Express）为旧实现，**当前以 `backend_django` 为准**。

## 功能地图

| 分组 | 模块 |
|------|------|
| 工作台 | 仓库列表、任务中心 |
| 入库 | 本地添加、磁盘扫描、互联网仓库 |
| 资产 | 标签分组 |
| 运维 | 定时更新、数据统计、审计日志 |
| 系统 | 凭证与环境、设置、关于/备份 |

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
- 前端通过 Vite 代理访问后端 `/api`

### 4) 可选：访问令牌

在「系统 → 设置」配置 `accessToken` 后，前端会把令牌写入本地并在请求头携带 `X-Access-Token`。未配置则保持本地开放模式。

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
- 可在「关于」页一键备份数据库
- 已在 `.gitignore` 忽略运行时数据库与缓存文件

## 目录结构

```text
HuazeGitManager/
├─ backend_django/         # Django 后端（当前主后端）
├─ web/                    # React 前端
├─ scripts/                # 启动与打包脚本
├─ data/                   # 本地数据目录（运行时生成）
└─ README.md
```

## 常见问题

### 1) 打包失败提示找不到 `web/dist`

请使用仓库内打包脚本（已包含前端构建）：

- Windows: `scripts/build-binary.bat`
- Linux: `scripts/build-binary.sh`

### 2) 开启了全局定时但不更新

确认「定时更新」页开关已开启；后端进程需持续运行（开发 `runserver` / 二进制均可）。单仓定时需在仓库「定时设置」中单独启用。

### 3) 接口返回 401

已启用访问令牌。请在设置中核对令牌，或清空令牌恢复开放模式。

## 开源与贡献

欢迎在 Gitee 提交 Issue / PR。

## License

MIT License（见 `LICENSE`）
