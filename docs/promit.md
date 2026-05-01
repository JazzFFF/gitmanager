# 项目：Git 代码仓库本地管理系统

## 项目背景
我经常从 GitHub 等平台 git clone 开源代码，导致本地磁盘上积累了大量仓库，管理混乱。更关键的是，克隆下来后经常忘记这个代码是干嘛的、什么协议、能不能商用、能不能二次开发。我需要开发一个本地 Web 系统来统一管理这些 git 仓库，并快速了解每个仓库的关键信息。

## 技术栈（严格遵循）
- 后端：Node.js + Express
- Git 操作：simple-git（npm 包）
- 前端：单个 HTML 文件，内嵌 CSS 和 JavaScript，不使用任何前端框架
- UI 样式：Tailwind CSS（CDN 引入）
- 图标：Lucide Icons（CDN 引入）
- 数据存储：本地 JSON 文件
- 文件系统操作：Node.js 原生 fs/path 模块
- 不使用数据库，不使用 TypeScript，不使用构建工具，不调用任何 AI API

## 项目结构
git-manager/
├── server.js
├── package.json
├── data/
│ └── repositories.json
└── public/
└── index.html

## 数据模型
json
{
“id”: “uuid-v4”,
“name”: “仓库名称”,
“localPath”: “/absolute/path/to/repo”,
“remoteUrl”: “https://github.com/xxx/xxx.git” ,
“description”: “用户自定义备注”,
“tags”: [“前端”, “工具”],
“language”: “JavaScript”,
“addedAt”: “2024-01-01T00:00:00Z”,
“lastScannedAt”: “2024-01-01T00:00:00Z”,

“gitInfo”: {
“currentBranch”: “main”,
“latestCommit”: {
“hash”: “abc1234”,
“message”: “fix: xxx”,
“author”: “zhangsan”,
“date”: “2024-01-01T00:00:00Z”
},
“branchCount”: 3,
“totalCommits”: 150
},

“sizeInfo”: {
“totalSizeMB”: 45.2,
“fileCount”: 320
},

“hasReadme”: true,
“readmeSummary”: “从 README 中提取的项目简介，最多200字”,

“licenseInfo”: {
“hasLicense”: true,
“licenseFile”: “LICENSE”,
“licenseType”: “MIT”,
“spdxId”: “MIT”,
“canCommercialUse”: true,
“canModify”: true,
“canDistribute”: true,
“canSublicense”: true,
“mustOpenSource”: false,
“riskLevel”: “low”,
“riskNote”: “MIT 协议，可自由使用、修改、商用和闭源分发”
},

“projectInfo”: {
“projectType”: “前端应用”,
“framework”: “React”,
“mainDeps”: [“react”, “react-dom”, “vite”],
“hasPackageJson”: true,
“hasDockerfile”: true,
“hasCI”: false,
“entryFile”: “src/main.tsx”
},

“githubMeta”: {
“isGithub”: true,
“owner”: “facebook”,
“repo”: “react”,
“stars”: 220000,
“forks”: 46000,
“openIssues”: 89,
“homepage”: “https://react.dev” ,
“topics”: [“javascript”, “library”, “frontend”]
},

“activityInfo”: {
“lastCommitDaysAgo”: 2,
“commitFrequency”: “活跃”,
“status”: “active”
}
}


## 后端 API 设计

### 仓库 CRUD
- `GET /api/repositories` — 获取所有仓库，支持 `?search=关键词&tag=标签&language=语言&license=MIT&riskLevel=low&sort=addedAt&order=desc`
- `POST /api/repositories` — 添加仓库（body: `{ localPath, remoteUrl?, description?, tags? }`），自动扫描全部信息
- `PUT /api/repositories/:id` — 更新仓库信息
- `DELETE /api/repositories/:id` — 删除记录

### 仓库操作
- `POST /api/repositories/:id/scan` — 重新扫描
- `POST /api/repositories/:id/pull` — git pull
- `GET /api/repositories/:id/branches` — 分支列表
- `GET /api/repositories/:id/log` — 最近 commits，`?count=20`
- `GET /api/repositories/:id/readme` — README 内容
- `GET /api/repositories/:id/tree` — 根目录文件树
- `GET /api/repositories/:id/license-detail` — 返回 LICENSE 文件的完整文本内容

### 批量操作
- `POST /api/repositories/batch/scan`
- `POST /api/repositories/batch/pull`

### 统计
- `GET /api/stats` — `{ totalCount, totalSizeMB, languageDistribution, tagDistribution, licenseDistribution, riskDistribution, projectTypeDistribution }`

### 标签
- `GET /api/tags` — 所有标签及计数

### 系统
- `POST /api/clone` — git clone 并自动添加

## 后端实现要点

### 1. 仓库扫描主函数（核心，添加和重新扫描都调用）
按顺序执行以下子扫描，每个子扫描独立 try-catch，某个失败不影响其他：

async function scanRepository(localPath, remoteUrl?) {
result = {}
result.gitInfo = await scanGitInfo(localPath) // simple-git
result.sizeInfo = await scanSizeInfo(localPath) // fs 递归，排除 .git
result.language = detectLanguage(localPath) // 扩展名统计
result.hasReadme = checkReadme(localPath) // 检查 README*
result.readmeSummary = extractReadmeSummary(localPath) // 提取首段纯文本
result.licenseInfo = analyzeLicense(localPath) // 协议分析
result.projectInfo = analyzeProject(localPath) // 项目类型和依赖
result.activityInfo = analyzeActivity(result.gitInfo) // 活跃度
if (!remoteUrl) result.remoteUrl = extractRemoteUrl(localPath)
if (isGithubUrl(result.remoteUrl)) {
result.githubMeta = await fetchGithubMeta(result.remoteUrl) // GitHub API
}
return result
}

### 2. LICENSE 协议分析（重点功能）

**步骤一：查找 LICENSE 文件**
- 在仓库根目录查找：`LICENSE`、`LICENSE.md`、`LICENSE.txt`、`LICENCE`、`LICENCE.md`、`COPYING`、`COPYING.md`（不区分大小写）
- 如果 package.json 中有 `license` 字段，也作为参考

**步骤二：识别协议类型**
先用文件名快速匹配（如 `LICENSE mit` → MIT），再用文件内容关键词匹配：
“MIT License” / “Permission is hereby granted” → MIT
“Apache License” / “Version 2.0” → Apache-2.0
“GNU GENERAL PUBLIC LICENSE” + “Version 3” → GPL-3.0
“GNU GENERAL PUBLIC LICENSE” + “Version 2” → GPL-2.0
“GNU Lesser” + “Version 3” → LGPL-3.0
“GNU Lesser” + “Version 2.1” → LGPL-2.1
“Mozilla Public License” → MPL-2.0
“GNU AFFERO” → AGPL-3.0
“BSD” + “Redistribution and use” → BSD (进一步区分 2-Clause/3-Clause)
“Eclipse Public License” → EPL-1.0
“Unlicense” → Unlicense
“CC0” → CC0-1.0


**步骤三：基于协议类型生成权限标签**
javascript
const LICENSE_RULES = {
‘MIT’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘MIT 协议，可自由使用、修改、商用和闭源分发’ },
‘Apache-2.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘Apache 2.0 协议，可自由使用和商用，需保留版权声明’ },
‘BSD-2-Clause’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘BSD 2-Clause 协议，宽松许可，可商用’ },
‘BSD-3-Clause’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘BSD 3-Clause 协议，宽松许可，可商用，不可使用作者名字推广’ },
‘GPL-3.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: true, riskLevel: ‘medium’, riskNote: ‘GPL 3.0 协议，可商用和修改，但衍生作品必须以相同协议开源’ },
‘GPL-2.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: true, riskLevel: ‘medium’, riskNote: ‘GPL 2.0 协议，可商用和修改，但衍生作品必须以相同协议开源’ },
‘LGPL-3.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘LGPL 3.0 协议，可商用，仅修改库本身需开源，调用方不受影响’ },
‘LGPL-2.1’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘LGPL 2.1 协议，可商用，仅修改库本身需开源，调用方不受影响’ },
‘MPL-2.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘MPL 2.0 协议，文件级 Copyleft，修改的文件需开源，其他文件不受影响’ },
‘AGPL-3.0’: { canCommercialUse: false, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: true, riskLevel: ‘high’, riskNote: ‘AGPL 3.0 协议，网络服务也需开源，商用风险极高，不推荐用于商业项目’ },
‘Unlicense’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘已放弃版权，进入公共领域，无任何限制’ },
‘CC0-1.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: true, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘CC0 协议，已放弃版权，无任何限制’ },
‘EPL-1.0’: { canCommercialUse: true, canModify: true, canDistribute: true, canSublicense: false, mustOpenSource: false, riskLevel: ‘low’, riskNote: ‘EPL 协议，文件级 Copyleft，类似 MPL，可商用’ },
}

// 无 LICENSE 文件时：
{ hasLicense: false, licenseType: null, riskLevel: ‘high’, riskNote: ‘未找到 LICENSE 文件，默认保留所有权利，使用存在法律风险’ }

// 无法识别协议时：
{ hasLicense: true, licenseType: ‘Unknown’, riskLevel: ‘medium’, riskNote: ‘存在 LICENSE 文件但无法自动识别协议类型，请手动查看’ }


### 3. README 摘要提取
- 读取 README.md / README.txt / README（按优先级）
- 去除所有 Markdown 语法（#、*、`、[]()、![]() 等）
- 取第一段非空文本，截取前 200 字符
- 如果 README 为空或不存在，尝试从 package.json 的 description 字段获取
- 如果都没有，返回 null

### 4. 项目类型和框架分析
按优先级检查根目录文件：
javascript
function analyzeProject(localPath) {
const rootFiles = fs.readdirSync(localPath)
const info = { projectType: ‘未知’, framework: ‘未知’, mainDeps: [], hasPackageJson: false, hasDockerfile: false, hasCI: false, entryFile: null }

// 检测 Docker 和 CI
info.hasDockerfile = rootFiles.some(f => /^dockerfile/i.test(f) || f === ‘docker-compose.yml’)
info.hasCI = rootFiles.some(f => [‘.github’, ‘.gitlab-ci.yml’, ‘.circleci’, ‘Jenkinsfile’].includes(f))

// Node.js / 前端
if (rootFiles.includes(‘package.json’)) {
info.hasPackageJson = true
const pkg = JSON.parse(fs.readFileSync(path.join(localPath, ‘package.json’), ‘utf-8’))
const allDeps = { …pkg.dependencies, …pkg.devDependencies }
info.mainDeps = Object.keys(allDeps).slice(0, 15) // 最多取15个

// 框架检测
if (allDeps['next']) { info.projectType = '前端应用'; info.framework = 'Next.js' }
else if (allDeps['nuxt']) { info.projectType = '前端应用'; info.framework = 'Nuxt.js' }
else if (allDeps['react']) { info.projectType = '前端应用'; info.framework = 'React' }
else if (allDeps['vue']) { info.projectType = '前端应用'; info.framework = 'Vue.js' }
else if (allDeps['angular']) { info.projectType = '前端应用'; info.framework = 'Angular' }
else if (allDeps['svelte']) { info.projectType = '前端应用'; info.framework = 'Svelte' }
else if (allDeps['express']) { info.projectType = '后端服务'; info.framework = 'Express' }
else if (allDeps['koa']) { info.projectType = '后端服务'; info.framework = 'Koa' }
else if (allDeps['nest']) { info.projectType = '后端服务'; info.framework = 'NestJS' }
else if (allDeps['electron']) { info.projectType = '桌面应用'; info.framework = 'Electron' }
else if (allDeps['vite']) { info.projectType = '前端应用'; info.framework = 'Vite' }
else if (allDeps['webpack']) { info.projectType = '前端应用'; info.framework = 'Webpack' }
else if (allDeps['eslint'] || allDeps['jest'] || allDeps['mocha']) { info.projectType = '工具库'; info.framework = 'Node.js' }
else { info.projectType = 'Node.js 项目'; info.framework = 'Node.js' }

// 入口文件
info.entryFile = pkg.main || 'index.js'

}

// Python
else if (rootFiles.some(f => f === ‘setup.py’ || f === ‘pyproject.toml’ || f === ‘requirements.txt’)) {
info.projectType = ‘Python 项目’
if (rootFiles.includes(‘requirements.txt’)) {
const req = fs.readFileSync(path.join(localPath, ‘requirements.txt’), ‘utf-8’)
info.mainDeps = req.split(‘\n’).filter(l => l && !l.startsWith(‘#’)).slice(0, 15)
}
if (info.mainDeps.some(d => d.includes(‘django’))) { info.framework = ‘Django’ }
else if (info.mainDeps.some(d => d.includes(‘flask’))) { info.framework = ‘Flask’ }
else if (info.mainDeps.some(d => d.includes(‘fastapi’))) { info.framework = ‘FastAPI’ }
else if (info.mainDeps.some(d => d.includes(‘sanic’))) { info.framework = ‘Sanic’ }
}

// Go
else if (rootFiles.includes(‘go.mod’)) {
info.projectType = ‘Go 项目’
const gomod = fs.readFileSync(path.join(localPath, ‘go.mod’), ‘utf-8’)
const moduleMatch = gomod.match(/module\s+(.+)/)
if (moduleMatch) info.framework = moduleMatch[1].split(‘/’).pop()
}

// Rust
else if (rootFiles.includes(‘Cargo.toml’)) {
info.projectType = ‘Rust 项目’
const cargo = fs.readFileSync(path.join(localPath, ‘Cargo.toml’), ‘utf-8’)
const deps = cargo.match(/
d
e
p
e
n
d
e
n
c
i
e
s
dependencies
([\s\S]*?)(?:[|$)/)
if (deps) info.mainDeps = deps[1].split(‘\n’).filter(l => l && l.includes(‘=’)).map(l => l.split(‘=’)[0].trim()).slice(0, 15)
}

// Java
else if (rootFiles.some(f => f === ‘pom.xml’ || f === ‘build.gradle’)) {
info.projectType = ‘Java 项目’
info.framework = rootFiles.includes(‘pom.xml’) ? ‘Maven’ : ‘Gradle’
}

// C/C++
else if (rootFiles.some(f => f === ‘CMakeLists.txt’ || f === ‘Makefile’)) {
info.projectType = ‘C/C++ 项目’
info.framework = rootFiles.includes(‘CMakeLists.txt’) ? ‘CMake’ : ‘Make’
}

// Ruby
else if (rootFiles.includes(‘Gemfile’)) {
info.projectType = ‘Ruby 项目’
const gemfile = fs.readFileSync(path.join(localPath, ‘Gemfile’), ‘utf-8’)
if (gemfile.includes(‘rails’)) info.framework = ‘Rails’
else if (gemfile.includes(‘sinatra’)) info.framework = ‘Sinatra’
}

// PHP
else if (rootFiles.includes(‘composer.json’)) {
info.projectType = ‘PHP 项目’
const comp = JSON.parse(fs.readFileSync(path.join(localPath, ‘composer.json’), ‘utf-8’))
if (comp.require?.[‘laravel/framework’]) info.framework = ‘Laravel’
else if (comp.require?.[‘symfony’]) info.framework = ‘Symfony’
}

// Swift
else if (rootFiles.includes(‘Package.swift’)) {
info.projectType = ‘Swift 项目’
info.framework = ‘Swift Package’
}

return info
}


### 5. GitHub 元数据获取（免费 API，无需 Key）
javascript
async function fetchGithubMeta(remoteUrl) {
// 从 URL 提取 owner/repo
// 例如 https://github.com/facebook/react.git → facebook/react
const match = remoteUrl.match(/github.com/:/([^/.]+)/)
if (!match) return null

const [, owner, repo] = match
try {
// GitHub 公开仓库 API 不需要 token，但有限流（60次/小时）
const res = await fetch(https://api.github.com/repos/${owner}/${repo} , {
headers: { ‘Accept’: ‘application/vnd.github.v3+json’, ‘User-Agent’: ‘GitVault’ }
})
if (!res.ok) return null
const data = await res.json()
return {
isGithub: true,
owner, repo,
stars: data.stargazers_count || 0,
forks: data.forks_count || 0,
openIssues: data.open_issues_count || 0,
homepage: data.homepage || null,
topics: data.topics || []
}
} catch (e) {
return null
}
}


### 6. 活跃度分析
javascript
function analyzeActivity(gitInfo) {
if (!gitInfo || !gitInfo.latestCommit) return { lastCommitDaysAgo: null, commitFrequency: ‘未知’, status: ‘unknown’ }
const daysAgo = Math.floor((Date.now() - new Date(gitInfo.latestCommit.date).getTime()) / 86400000)
let commitFrequency, status
if (daysAgo <= 3) { commitFrequency = ‘非常活跃’; status = ‘active’ }
else if (daysAgo <= 14) { commitFrequency = ‘活跃’; status = ‘active’ }
else if (daysAgo <= 60) { commitFrequency = ‘一般’; status = ‘moderate’ }
else if (daysAgo <= 180) { commitFrequency = ‘不活跃’; status = ‘inactive’ }
else { commitFrequency = ‘停滞’; status = ‘dead’ }
return { lastCommitDaysAgo: daysAgo, commitFrequency, status }
}

### 7. 语言检测映射表
同之前版本，保持不变。

## 前端页面设计

### 整体布局
- 左侧边栏（固定宽度 260px）：Logo + 导航 + 标签 + 协议分布 + 统计
- 右侧主内容区：顶部工具栏 + 仓库卡片网格
- 深色主题，深灰底 + 绿色强调色（git 风格），不用蓝紫色

### 仓库卡片设计（重点改动）
每张卡片从上到下：
1. **顶部行**：仓库名（大字，可点击进入详情）+ 语言色标 + 协议标签
2. **项目简介**：readmeSummary，最多显示 3 行，超出省略号
3. **协议权限标签行**（这个是核心亮点）：
   - 用小图标+文字的 pill 标签展示：✅可商用 / ✅可二次开发 / ⚠️需开源 / ❌不可商用
   - 根据 riskLevel 着色：low=绿色调、medium=黄色调、high=红色调
   - 无 LICENSE 的卡片，这一行显示红色 ⚠️ 无许可证
4. **信息行**：框架标签 + 当前分支 + 磁盘大小
5. **底部行**：活跃度指示（绿/黄/红小圆点 + 文字） + GitHub Stars（如果有的话，显示 ⭐ 1.2k） + 最新 commit 相对时间
6. **操作按钮行**：VS Code / 终端 / 文件夹 / Pull / 扫描 / 更多

### 卡片协议权限标签的视觉规范

可商用：绿色背景 pill → bg-emerald-900/40 text-emerald-400 border-emerald-700
可修改：绿色背景 pill → 同上
需开源：黄色背景 pill → bg-amber-900/40 text-amber-400 border-amber-700
不可商用：红色背景 pill → bg-red-900/40 text-red-400 border-red-700
无许可证：红色背景 pill → bg-red-900/50 text-red-300 border-red-600，带闪烁动画提示风险


### 仓库详情弹窗（重点改动，信息量最大的页面）
分为多个 Tab 页签：

**Tab 1：概览**
- 项目简介（完整 readmeSummary）
- 基本信息 table：路径、远程地址（可点击跳转）、语言、框架、项目类型
- GitHub 元数据卡片（如果有）：Stars、Forks、Issues、Homepage 链接、Topics 标签
- 活跃度面板：最后 commit 时间、commit 总数、分支数、活跃状态

**Tab 2：许可证详情**（重点 Tab）
- 协议名称大字展示
- 权限清单（用图标清单形式，每个权限一行）：
  - ✅ / ❌ 商业使用
  - ✅ / ❌ 修改代码
  - ✅ / ❌ 分发
  - ✅ / ❌ 闭源分发（Sublicense）
  - ⚠️ / — 衍生作品需开源
- 风险等级：大字显示 低/中/高 + 风险说明文字
- LICENSE 原文：可展开/折叠查看完整 LICENSE 文件内容，用 `<pre>` 展示
- 无 LICENSE 时：红色警告区域，提示法律风险

**Tab 3：技术栈**
- 框架和项目类型
- 主要依赖列表（标签云形式）
- 是否有 Dockerfile、CI 配置
- 入口文件

**Tab 4：Commits**
- 最近 20 条 commit 列表

**Tab 5：文件**
- 根目录文件树

**Tab 6：README**
- 完整 README 渲染（简单 Markdown 转 HTML）

### 侧边栏增加内容
在原有导航基础上增加：
- **协议筛选**：显示各协议的仓库数量，点击可筛选
  - MIT (12)
  - Apache-2.0 (5)
  - GPL-3.0 (3)
  - 无许可证 (8)  ← 红色显示
- **风险筛选**：
  - 🟢 低风险
  - 🟡 中风险
  - 🔴 高风险

### 顶部工具栏增加筛选
在原有搜索、语言筛选基础上增加：
- 协议类型下拉筛选
- 风险等级下拉筛选
- 项目类型下拉筛选

### 统计页面（点击侧边栏"统计"进入）
如果侧边栏有统计入口，显示一个统计面板：
- 仓库总数、总大小
- 语言分布（水平条形图，用 div 实现不用图表库）
- 协议分布（饼图用 div+conic-gradient 实现）
- 风险分布（红黄绿三段条）
- 项目类型分布
- 活跃度分布
- Top 10 最大的仓库

## 开发步骤（严格按顺序）

### Step 1：项目初始化
- 创建 package.json，安装 express、simple-git、uuid
- 创建目录结构和空 data/repositories.json

### Step 2：后端数据层
- JSON 读写工具函数
- CRUD 的 GET、POST、PUT、DELETE

### Step 3：后端 Git 扫描
- scanGitInfo 函数
- detectLanguage 函数
- scanSizeInfo 函数

### Step 4：后端协议分析
- analyzeLicense 函数（查找文件 → 识别类型 → 匹配规则 → 返回权限）
- extractReadmeSummary 函数
- LICENSE_RULES 常量定义

### Step 5：后端项目分析
- analyzeProject 函数（完整实现上述所有语言/框架检测逻辑）
- analyzeActivity 函数

### Step 6：后端 GitHub 元数据
- fetchGithubMeta 函数
- 将其集成到 scanRepository 主函数中

### Step 7：后端组装和剩余 API
- scanRepository 主函数（串联所有子扫描）
- pull、log、branches、readme、tree、license-detail 接口
- batch 操作、stats、tags、clone 接口

### Step 8：前端 HTML 骨架
- 整体布局（侧边栏 + 主内容区）
- 深色主题 CSS 变量
- Tailwind + Lucide 引入

### Step 9：前端仓库卡片
- 卡片渲染（含协议权限标签、活跃度、GitHub stars）
- 搜索和筛选联动
- 空状态

### Step 10：前端详情弹窗
- 6 个 Tab 页签实现
- Tab 2 许可证详情的完整 UI
- 权限清单、风险等级、LICENSE 原文展示

### Step 11：前端操作弹窗
- 添加仓库、Clone 仓库、编辑仓库弹窗
- Toast 通知

### Step 12：前端侧边栏和统计
- 协议筛选、风险筛选
- 统计面板（用纯 div 实现的图表）

### Step 13：联调优化
- 全流程测试
- 加载状态、错误处理
- 响应式适配

## 重要约束
1. 所有代码写在一个 server.js 和一个 index.html 中
2. 不使用任何 API Key，不调用 AI 接口，GitHub API 用无 token 的公开接口
3. 前端所有文案用中文，代码注释用中文
4. `node server.js` 直接启动，监听 3456 端口，自动打开浏览器
5. 路径统一用 path.resolve 转绝对路径
6. 前端 fetch 统一封装带错误处理
7. 协议分析是本系统的核心亮点，必须完整实现所有常见开源协议的识别和权限判断

请开始实现，按步骤逐一完成，每一步确保可运行后再进行下一步。
