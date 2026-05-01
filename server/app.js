const express = require("express");
const cors = require("cors");
const path = require("path");
const open = require("child_process");
const fs = require("fs");
const simpleGit = require("simple-git");
const { v4: uuidv4 } = require("uuid");
const repositoriesRouter = require("./routes/repositories");
const statsRouter = require("./routes/stats");
const tagsRouter = require("./routes/tags");
const { scanRepository } = require("./services/scannerService");
const { readRepositories, writeRepositories, readSettings, writeSettings } = require("./utils/fileDb");
const { createOperationLogger } = require("./utils/opLogs");

const app = express();
const port = Number(process.env.PORT || 3050);
let autoPullTimer = null;

function normalizeRemoteUrl(url) {
  return String(url || "").trim().replace(/\.git$/, "").toLowerCase();
}

function inferRepoNameFromRemoteUrl(remoteUrl) {
  const normalized = String(remoteUrl || "").trim().replace(/\/+$/, "").replace(/\.git$/i, "");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || "repo";
}

function sanitizeFolderName(folderName) {
  return String(folderName || "")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\.+$/g, "")
    .slice(0, 120);
}

function normalizeRepoSchedule(schedule) {
  return {
    enabled: Boolean(schedule?.enabled),
    intervalMinutes: Math.max(Number(schedule?.intervalMinutes || 60), 1),
    lastRunAt: schedule?.lastRunAt || null,
    lastResult: schedule?.lastResult || null,
  };
}

function buildAutoDescription(scanned) {
  const summary = String(scanned?.readmeSummary || "").trim();
  if (summary) return summary.slice(0, 200);
  const type = scanned?.projectInfo?.projectType || "未知项目";
  const framework = scanned?.projectInfo?.framework || "未知框架";
  return `${type}（${framework}）`;
}

function selectFolderBySystemDialog() {
  const errors = [];
  try {
    if (process.platform === "win32") {
      const scripts = [
        // 仅使用一种目录选择方式，避免用户取消后再次弹窗。
        "$shell = New-Object -ComObject Shell.Application; $folder = $shell.BrowseForFolder(0, '请选择项目目录', 0, 0); [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; if ($folder -ne $null) { Write-Output $folder.Self.Path } else { Write-Output '__CANCELLED__' }",
      ];
      for (let i = 0; i < scripts.length; i += 1) {
        const script = scripts[i];
        try {
          const output = open.execFileSync(
            "powershell.exe",
            ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script],
            { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
          ).trim();
          if (output === "__CANCELLED__") return "";
          if (output) return output;
          return "";
        } catch (error) {
          errors.push(error?.stderr?.toString?.() || error.message);
          // 仅当当前策略执行错误时才允许继续尝试下一策略。
          if (i === scripts.length - 1) {
            throw new Error(errors.join(" | "));
          }
        }
      }
      return "";
    }
    if (process.platform === "darwin") {
      const command = `osascript -e 'POSIX path of (choose folder with prompt "请选择项目目录")'`;
      return open.execSync(command, { encoding: "utf-8" }).trim();
    }
    const command = `zenity --file-selection --directory --title="请选择项目目录"`;
    return open.execSync(command, { encoding: "utf-8" }).trim();
  } catch (error) {
    console.error("selectFolderBySystemDialog failed:", error.message);
    return "";
  }
}

function normalizeSelectedFolderPath(rawOutput) {
  const text = String(rawOutput || "").replace(/\u0000/g, "").trim();
  if (!text || text === "__CANCELLED__") return "";
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^['"]|['"]$/g, ""))
    .filter(Boolean);
  if (!lines.length) return "";
  const candidate =
    lines.find((line) => /^[a-zA-Z]:\\/.test(line) || line.startsWith("\\\\") || line.startsWith("/")) ||
    lines[lines.length - 1];
  return candidate.trim();
}

async function pullAndRescanRepository(repository) {
  const git = simpleGit({ baseDir: repository.localPath });
  await git.pull();
  const scanned = await scanRepository(repository.localPath, repository.remoteUrl);
  return {
    ...repository,
    ...scanned,
    id: repository.id,
    addedAt: repository.addedAt,
    description: repository.description,
    tags: repository.tags || [],
    lastScannedAt: new Date().toISOString(),
  };
}

async function executeAutoPull() {
  const startedAt = new Date().toISOString();
  const repositories = readRepositories();
  const next = [...repositories];
  const results = [];
  const nowMs = Date.now();
  for (let i = 0; i < next.length; i += 1) {
    const repo = next[i];
    if (!repo.remoteUrl) continue;
    const schedule = normalizeRepoSchedule(repo.schedule);
    if (!schedule.enabled) continue;
    const lastMs = schedule.lastRunAt ? new Date(schedule.lastRunAt).getTime() : 0;
    if (lastMs && nowMs - lastMs < schedule.intervalMinutes * 60 * 1000) continue;
    try {
      const updated = await pullAndRescanRepository(repo);
      const at = new Date().toISOString();
      next[i] = {
        ...updated,
        schedule: normalizeRepoSchedule({
          ...schedule,
          lastRunAt: at,
          lastResult: { success: true, message: "定时更新成功", at },
        }),
      };
      results.push({ id: repo.id, name: repo.name, success: true });
    } catch (error) {
      // 定时任务容错：单仓失败不影响其他仓库。
      const at = new Date().toISOString();
      next[i] = {
        ...repo,
        schedule: normalizeRepoSchedule({
          ...schedule,
          lastRunAt: at,
          lastResult: { success: false, message: error.message, at },
        }),
      };
      results.push({ id: repo.id, name: repo.name, success: false, message: error.message });
    }
  }
  writeRepositories(next);
  const settings = readSettings();
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    total: results.length,
    successCount: results.filter((item) => item.success).length,
    failCount: results.filter((item) => !item.success).length,
    results,
  };
  writeSettings({
    ...settings,
    lastRunAt: new Date().toISOString(),
    lastRunSummary: summary,
    runHistory: [summary, ...(settings.runHistory || [])].slice(0, 20),
  });
  return summary;
}

function resetAutoPullScheduler() {
  if (autoPullTimer) {
    clearInterval(autoPullTimer);
    autoPullTimer = null;
  }
  const intervalMs = 60 * 1000;
  autoPullTimer = setInterval(() => {
    executeAutoPull().catch(() => {});
  }, intervalMs);
}

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (req, res) => {
  res.json({ success: true, data: { status: "ok" } });
});

app.use("/api/repositories", repositoriesRouter);
app.use("/api/stats", statsRouter);
app.use("/api/tags", tagsRouter);

app.post("/api/clone", async (req, res) => {
  const logger = createOperationLogger({ type: "clone-repository", target: req.body?.remoteUrl || null });
  try {
    const { remoteUrl, targetPath, description = "", tags = [] } = req.body || {};
    if (!remoteUrl || !targetPath) {
      logger.error("参数校验失败：remoteUrl 和 targetPath 必填");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "remoteUrl 和 targetPath 必填" });
    }
    logger.step("开始 clone 仓库", { remoteUrl, targetPath });
    const absolutePath = path.resolve(targetPath);
    const git = simpleGit();
    await git.clone(remoteUrl, absolutePath);
    logger.step("clone 完成，开始扫描");
    const scanned = await scanRepository(absolutePath, remoteUrl);
    const finalDescription = String(description || "").trim() || buildAutoDescription(scanned);
    const repositories = readRepositories();
    const now = new Date().toISOString();
    const created = {
      id: uuidv4(),
      ...scanned,
      description: finalDescription,
      tags: Array.isArray(tags) ? tags : [],
      schedule: normalizeRepoSchedule(null),
      addedAt: now,
      lastScannedAt: now,
    };
    repositories.push(created);
    writeRepositories(repositories);
    logger.step("仓库入库完成", { repoId: created.id, name: created.name });
    logger.finalize("success");
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    logger.error(`clone 失败：${error.message}`);
    logger.finalize("failed");
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post("/api/remote/sync", async (req, res) => {
  const logger = createOperationLogger({ type: "remote-sync", target: req.body?.remoteUrl || null });
  try {
    const { remoteUrl, targetPath, folderName, description = "", tags = [], mode = "sync" } = req.body || {};
    if (!remoteUrl) {
      logger.error("参数校验失败：remoteUrl 必填");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "remoteUrl 必填" });
    }
    if (!["sync", "update-only", "clone-only"].includes(mode)) {
      logger.error("参数校验失败：mode 非法", { mode });
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "mode 仅支持 sync/update-only/clone-only" });
    }
    logger.step("开始远程同步", { remoteUrl, mode });
    const repositories = readRepositories();
    const normalized = normalizeRemoteUrl(remoteUrl);
    const existIndex = repositories.findIndex(
      (item) => normalizeRemoteUrl(item.remoteUrl) === normalized,
    );

    if (existIndex >= 0) {
      if (mode === "clone-only") {
        logger.error("clone-only 模式失败：仓库已存在");
        logger.finalize("failed");
        return res.status(409).json({ success: false, message: "仓库已存在，clone-only 模式不可更新" });
      }
      logger.step("命中已存在仓库，执行 pull + scan", { repoId: repositories[existIndex].id });
      const updated = await pullAndRescanRepository(repositories[existIndex]);
      repositories[existIndex] = {
        ...updated,
        schedule: normalizeRepoSchedule(repositories[existIndex].schedule),
      };
      writeRepositories(repositories);
      logger.step("已存在仓库更新完成", { repoId: updated.id, name: updated.name });
      logger.finalize("success");
      return res.json({ success: true, data: updated, message: "远程仓库已更新" });
    }

    if (mode === "update-only") {
      logger.error("update-only 模式失败：仓库不存在");
      logger.finalize("failed");
      return res.status(404).json({ success: false, message: "仓库不存在，update-only 模式不可克隆" });
    }

    if (!targetPath) {
      logger.error("参数校验失败：targetPath 缺失");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "新仓库需要提供 targetPath" });
    }
    const safeFolderName = sanitizeFolderName(folderName) || inferRepoNameFromRemoteUrl(remoteUrl);
    const absolutePath = path.resolve(targetPath, safeFolderName);
    if (fs.existsSync(absolutePath)) {
      logger.error("目标目录已存在", { absolutePath });
      logger.finalize("failed");
      return res.status(409).json({
        success: false,
        message: `目标目录已存在：${absolutePath}，请修改文件夹名或目标路径`,
      });
    }
    logger.step("执行 clone", { absolutePath });
    const git = simpleGit();
    await git.clone(remoteUrl, absolutePath);
    logger.step("clone 完成，开始扫描");
    const scanned = await scanRepository(absolutePath, remoteUrl);
    const finalDescription = String(description || "").trim() || buildAutoDescription(scanned);
    const now = new Date().toISOString();
    const created = {
      id: uuidv4(),
      ...scanned,
      description: finalDescription,
      tags: Array.isArray(tags) ? tags : [],
      schedule: normalizeRepoSchedule(null),
      addedAt: now,
      lastScannedAt: now,
    };
    repositories.push(created);
    writeRepositories(repositories);
    logger.step("新仓库入库完成", { repoId: created.id, name: created.name });
    logger.finalize("success");
    return res.status(201).json({ success: true, data: created, message: "远程仓库已摘取并添加" });
  } catch (error) {
    logger.error(`远程同步失败：${error.message}`);
    logger.finalize("failed");
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.get("/api/system/select-folder", (req, res) => {
  const selectedPath = normalizeSelectedFolderPath(selectFolderBySystemDialog());
  if (!selectedPath) {
    return res.status(400).json({ success: false, message: "未选择文件夹或系统不支持目录选择器" });
  }
  console.log("select-folder selected:", selectedPath);
  return res.json({ success: true, data: { path: selectedPath } });
});

app.get("/api/scheduler", (req, res) => {
  const settings = readSettings();
  return res.json({ success: true, data: settings });
});

app.post("/api/scheduler", (req, res) => {
  const { autoPullEnabled, intervalMinutes } = req.body || {};
  const current = readSettings();
  const next = {
    ...current,
    autoPullEnabled: typeof autoPullEnabled === "boolean" ? autoPullEnabled : current.autoPullEnabled,
    intervalMinutes:
      intervalMinutes !== undefined ? Math.max(Number(intervalMinutes || 60), 1) : current.intervalMinutes,
  };
  writeSettings(next);
  resetAutoPullScheduler();
  return res.json({ success: true, data: next, message: "定时更新配置已保存" });
});

app.post("/api/scheduler/run", async (req, res) => {
  try {
    const summary = await executeAutoPull();
    return res.json({ success: true, data: summary, message: "已执行一次更新任务" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.delete("/api/scheduler/history", (req, res) => {
  const settings = readSettings();
  const next = {
    ...settings,
    runHistory: [],
  };
  writeSettings(next);
  return res.json({ success: true, data: next, message: "更新历史已清空" });
});

app.delete("/api/scheduler/history/:startedAt", (req, res) => {
  const startedAt = decodeURIComponent(req.params.startedAt || "");
  if (!startedAt) {
    return res.status(400).json({ success: false, message: "startedAt 参数不能为空" });
  }
  const settings = readSettings();
  const history = Array.isArray(settings.runHistory) ? settings.runHistory : [];
  const nextHistory = history.filter((item) => String(item?.startedAt || "") !== startedAt);
  if (nextHistory.length === history.length) {
    return res.status(404).json({ success: false, message: "未找到对应历史记录" });
  }
  const next = {
    ...settings,
    runHistory: nextHistory,
  };
  writeSettings(next);
  return res.json({ success: true, data: next, message: "历史记录已删除" });
});

const webDistPath = path.resolve(__dirname, "../web/dist");
app.use(express.static(webDistPath));

app.use((req, res) => {
  res.sendFile(path.join(webDistPath, "index.html"));
});

app.listen(port, () => {
  resetAutoPullScheduler();
  console.log(`Git Manager server running at http://localhost:${port}`);
  if (process.env.NODE_ENV !== "production") {
    const url = process.env.DEV_WEB_URL || "http://localhost:3050";
    const command =
      process.platform === "win32"
        ? `start ${url}`
        : process.platform === "darwin"
          ? `open ${url}`
          : `xdg-open ${url}`;
    open.exec(command);
  }
});
