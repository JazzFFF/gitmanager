const express = require("express");
const fs = require("fs");
const path = require("path");
const simpleGit = require("simple-git");
const { v4: uuidv4 } = require("uuid");
const { readRepositories, writeRepositories } = require("../utils/fileDb");
const { scanRepository } = require("../services/scannerService");
const { readLogs, createOperationLogger } = require("../utils/opLogs");

const router = express.Router();

function normalizeRemoteUrl(url) {
  return String(url || "").trim().replace(/\.git$/i, "").toLowerCase();
}

function findGitCandidatesInChildren(basePath) {
  try {
    const entries = fs.readdirSync(basePath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(basePath, entry.name))
      .filter((childPath) => fs.existsSync(path.join(childPath, ".git")))
      .slice(0, 10);
  } catch (error) {
    return [];
  }
}

async function ensureValidGitRepository(localPath) {
  const normalizedInput = String(localPath || "").trim().replace(/^['"]|['"]$/g, "");
  const absolutePath = path.resolve(normalizedInput);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`本地路径不存在：${absolutePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isDirectory()) {
    throw new Error("该路径不是文件夹");
  }
  const gitMarker = path.join(absolutePath, ".git");
  const hasGitMarker = fs.existsSync(gitMarker);
  const git = simpleGit({ baseDir: absolutePath });
  let isRepo = false;
  try {
    const revParse = await git.raw(["rev-parse", "--is-inside-work-tree"]);
    if (String(revParse || "").trim() === "true") {
      isRepo = true;
    }
  } catch (error) {
    // ignore: fallback to other checks
  }
  if (!isRepo) {
    try {
      isRepo = await git.checkIsRepo();
    } catch (error) {
      isRepo = false;
    }
  }
  if (!isRepo && hasGitMarker) {
    isRepo = true;
  }
  if (!isRepo) {
    const candidates = findGitCandidatesInChildren(absolutePath);
    if (candidates.length) {
      throw new Error(
        `不是一个有效的 Git 仓库，仓库路径：${absolutePath}。检测到该目录下存在 Git 子项目，可尝试选择：${candidates.join("、")}`,
      );
    }
    throw new Error(`不是一个有效的 Git 仓库，仓库路径：${absolutePath}`);
  }
  return absolutePath;
}

function findRepositoryById(id) {
  const repositories = readRepositories();
  const index = repositories.findIndex((item) => item.id === id);
  if (index < 0) {
    return { repositories, index, repository: null };
  }
  return { repositories, index, repository: repositories[index] };
}

function buildTree(targetPath, level = 0, maxLevel = 3) {
  if (level > maxLevel) return [];
  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  return entries
    .filter((entry) => entry.name !== ".git")
    .map((entry) => {
      const fullPath = path.join(targetPath, entry.name);
      return {
        name: entry.name,
        type: entry.isDirectory() ? "directory" : "file",
        children: entry.isDirectory() ? buildTree(fullPath, level + 1, maxLevel) : undefined,
      };
    });
}

function normalizeSchedule(schedule) {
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

router.get("/", (req, res) => {
  const { search = "", language, license, riskLevel } = req.query;
  const repositories = readRepositories();
  const keyword = String(search).toLowerCase();
  const filtered = repositories.filter((repo) => {
    const matchesSearch =
      !keyword ||
      repo.name?.toLowerCase().includes(keyword) ||
      repo.description?.toLowerCase().includes(keyword) ||
      repo.localPath?.toLowerCase().includes(keyword);
    const matchesLanguage = !language || repo.language === language;
    const matchesLicense = !license || repo.licenseInfo?.licenseType === license;
    const matchesRisk = !riskLevel || repo.licenseInfo?.riskLevel === riskLevel;
    return matchesSearch && matchesLanguage && matchesLicense && matchesRisk;
  });
  res.json({ success: true, data: filtered });
});

router.post("/", async (req, res) => {
  const logger = createOperationLogger({ type: "add-local-repository", target: req.body?.localPath || null });
  try {
    const { localPath, remoteUrl, description = "", tags = [] } = req.body;
    if (!localPath) {
      logger.error("参数校验失败：localPath 必填");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "localPath 必填" });
    }
    logger.step("开始校验本地仓库路径", { localPath });
    const absolutePath = await ensureValidGitRepository(localPath);
    logger.step("本地路径校验通过", { absolutePath });

    const repositories = readRepositories();
    const localPathExists = repositories.some(
      (item) => path.resolve(item.localPath) === absolutePath,
    );
    if (localPathExists) {
      logger.error("去重失败：本地路径已存在", { absolutePath });
      logger.finalize("failed");
      return res.status(409).json({ success: false, message: "该仓库路径已存在，已自动去重" });
    }
    if (remoteUrl) {
      const remoteExists = repositories.some(
        (item) => normalizeRemoteUrl(item.remoteUrl) === normalizeRemoteUrl(remoteUrl),
      );
      if (remoteExists) {
        logger.error("去重失败：远程地址已存在", { remoteUrl });
        logger.finalize("failed");
        return res.status(409).json({ success: false, message: "该远程仓库已存在，已自动去重" });
      }
    }

    logger.step("开始扫描仓库信息");
    const scanned = await scanRepository(absolutePath, remoteUrl);
    logger.step("仓库扫描完成", { name: scanned.name, language: scanned.language });
    const finalDescription = String(description || "").trim() || buildAutoDescription(scanned);
    const now = new Date().toISOString();
    const created = {
      id: uuidv4(),
      ...scanned,
      description: finalDescription,
      tags: Array.isArray(tags) ? tags : [],
      schedule: normalizeSchedule(null),
      addedAt: now,
      lastScannedAt: now,
    };
    repositories.push(created);
    writeRepositories(repositories);
    logger.step("仓库写入完成", { repoId: created.id, name: created.name });
    logger.finalize("success");
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    logger.error(`添加仓库失败：${error.message}`);
    logger.finalize("failed");
    return res.status(400).json({ success: false, message: error.message });
  }
});

router.put("/:id", (req, res) => {
  const repositories = readRepositories();
  const index = repositories.findIndex((item) => item.id === req.params.id);
  if (index < 0) {
    return res.status(404).json({ success: false, message: "仓库不存在" });
  }
  const current = repositories[index];
  const payload = req.body || {};
  repositories[index] = {
    ...current,
    ...payload,
    id: current.id,
    localPath: current.localPath,
    lastScannedAt: current.lastScannedAt,
  };
  writeRepositories(repositories);
  return res.json({ success: true, data: repositories[index] });
});

router.delete("/:id", (req, res) => {
  const repositories = readRepositories();
  const next = repositories.filter((item) => item.id !== req.params.id);
  if (next.length === repositories.length) {
    return res.status(404).json({ success: false, message: "仓库不存在" });
  }
  writeRepositories(next);
  return res.json({ success: true, message: "已从列表移除（未删除磁盘文件）" });
});

router.delete("/:id/destroy", (req, res) => {
  try {
    const repositories = readRepositories();
    const index = repositories.findIndex((item) => item.id === req.params.id);
    if (index < 0) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const target = repositories[index];
    if (target.localPath && fs.existsSync(target.localPath)) {
      fs.rmSync(target.localPath, { recursive: true, force: true });
    }
    const next = repositories.filter((item) => item.id !== req.params.id);
    writeRepositories(next);
    return res.json({ success: true, message: "仓库已删除（含磁盘文件）" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/:id/scan", async (req, res) => {
  try {
    const repositories = readRepositories();
    const index = repositories.findIndex((item) => item.id === req.params.id);
    if (index < 0) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const current = repositories[index];
    const scanned = await scanRepository(current.localPath, current.remoteUrl);
    const updated = {
      ...current,
      ...scanned,
      id: current.id,
      addedAt: current.addedAt,
      description: current.description,
      tags: current.tags || [],
      schedule: normalizeSchedule(current.schedule),
      lastScannedAt: new Date().toISOString(),
    };
    repositories[index] = updated;
    writeRepositories(repositories);
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/:id/schedule", (req, res) => {
  const repositories = readRepositories();
  const index = repositories.findIndex((item) => item.id === req.params.id);
  if (index < 0) {
    return res.status(404).json({ success: false, message: "仓库不存在" });
  }
  const current = repositories[index];
  const next = normalizeSchedule({
    ...current.schedule,
    enabled: req.body?.enabled,
    intervalMinutes: req.body?.intervalMinutes,
  });
  repositories[index] = { ...current, schedule: next };
  writeRepositories(repositories);
  return res.json({ success: true, data: repositories[index], message: "定时更新配置已保存" });
});

router.post("/:id/schedule/run", async (req, res) => {
  const logger = createOperationLogger({ type: "repo-schedule-run", repoId: req.params.id });
  try {
    const repositories = readRepositories();
    const index = repositories.findIndex((item) => item.id === req.params.id);
    if (index < 0) {
      logger.error("仓库不存在");
      logger.finalize("failed");
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const current = repositories[index];
    logger.step("开始执行单仓立即更新", {
      repoId: current.id,
      repoName: current.name,
      localPath: current.localPath,
      remoteUrl: current.remoteUrl,
    });
    if (!current.remoteUrl) {
      logger.error("仓库没有远程地址，无法执行更新");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "该仓库没有远程地址，无法执行更新" });
    }
    const git = simpleGit({ baseDir: current.localPath });
    logger.step("执行 Git 命令", {
      command: "git pull",
      baseDir: current.localPath,
    });
    await git.pull();
    logger.step("Git pull 完成，开始扫描仓库", {
      command: "scanRepository(localPath, remoteUrl)",
      localPath: current.localPath,
      remoteUrl: current.remoteUrl,
    });
    const scanned = await scanRepository(current.localPath, current.remoteUrl);
    logger.step("扫描完成，准备写回仓库数据", {
      language: scanned.language,
      branch: scanned.gitInfo?.currentBranch,
    });
    const now = new Date().toISOString();
    repositories[index] = {
      ...current,
      ...scanned,
      description: current.description,
      tags: current.tags || [],
      schedule: normalizeSchedule({
        ...current.schedule,
        lastRunAt: now,
        lastResult: { success: true, message: "单仓更新成功", at: now },
      }),
      lastScannedAt: now,
    };
    writeRepositories(repositories);
    logger.step("单仓立即更新完成", {
      repoId: current.id,
      updatedAt: now,
    });
    logger.finalize("success");
    return res.json({ success: true, data: repositories[index], message: "已执行单仓更新（含 pull + scan）" });
  } catch (error) {
    logger.error(`单仓立即更新失败：${error.message}`);
    logger.finalize("failed");
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/:id/license-detail", (req, res) => {
  const { repository: repo } = findRepositoryById(req.params.id);
  if (!repo) {
    return res.status(404).json({ success: false, message: "仓库不存在" });
  }
  return res.json({
    success: true,
    data: {
      licenseInfo: repo.licenseInfo || null,
      licenseText: repo.licenseInfo?.licenseText || null,
    },
  });
});

router.post("/:id/pull", async (req, res) => {
  const logger = createOperationLogger({ type: "pull-repository", repoId: req.params.id });
  try {
    const { repository } = findRepositoryById(req.params.id);
    if (!repository) {
      logger.error("仓库不存在");
      logger.finalize("failed");
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    logger.step("开始执行 pull", { repoName: repository.name, localPath: repository.localPath });
    const git = simpleGit({ baseDir: repository.localPath });
    logger.step("执行 Git 命令", { command: "git pull", baseDir: repository.localPath });
    const result = await git.pull();
    logger.step("pull 执行完成");
    logger.finalize("success");
    return res.json({ success: true, data: result, message: "pull 完成" });
  } catch (error) {
    logger.error(`pull 失败：${error.message}`);
    logger.finalize("failed");
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/:id/branches", async (req, res) => {
  try {
    const { repository } = findRepositoryById(req.params.id);
    if (!repository) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const git = simpleGit({ baseDir: repository.localPath });
    const branch = await git.branch();
    return res.json({ success: true, data: branch.all || [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/:id/log", async (req, res) => {
  try {
    const { repository } = findRepositoryById(req.params.id);
    const count = Math.max(Number(req.query.count || 20), 1);
    if (!repository) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const git = simpleGit({ baseDir: repository.localPath });
    const log = await git.log({ maxCount: count });
    return res.json({ success: true, data: log.all || [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/:id/readme", (req, res) => {
  try {
    const { repository } = findRepositoryById(req.params.id);
    if (!repository) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const fileNames = ["README.md", "README.txt", "README"];
    const readme = fileNames.find((item) => fs.existsSync(path.join(repository.localPath, item)));
    if (!readme) {
      return res.json({ success: true, data: null, message: "未找到 README" });
    }
    const content = fs.readFileSync(path.join(repository.localPath, readme), "utf-8");
    return res.json({ success: true, data: { fileName: readme, content } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/:id/tree", (req, res) => {
  try {
    const { repository } = findRepositoryById(req.params.id);
    if (!repository) {
      return res.status(404).json({ success: false, message: "仓库不存在" });
    }
    const tree = buildTree(repository.localPath);
    return res.json({ success: true, data: tree });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/batch/scan", async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (!ids.length) {
      return res.status(400).json({ success: false, message: "ids 不能为空" });
    }
    const repositories = readRepositories();
    const idSet = new Set(ids);
    const results = [];

    for (let i = 0; i < repositories.length; i += 1) {
      const repo = repositories[i];
      if (!idSet.has(repo.id)) continue;
      try {
        const scanned = await scanRepository(repo.localPath, repo.remoteUrl);
        repositories[i] = {
          ...repo,
          ...scanned,
          id: repo.id,
          addedAt: repo.addedAt,
          description: repo.description,
          tags: repo.tags || [],
          lastScannedAt: new Date().toISOString(),
        };
        results.push({ id: repo.id, success: true });
      } catch (error) {
        results.push({ id: repo.id, success: false, message: error.message });
      }
    }

    writeRepositories(repositories);
    return res.json({ success: true, data: results });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/batch/pull", async (req, res) => {
  const logger = createOperationLogger({ type: "batch-pull" });
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (!ids.length) {
      logger.error("参数校验失败：ids 不能为空");
      logger.finalize("failed");
      return res.status(400).json({ success: false, message: "ids 不能为空" });
    }
    logger.step("开始批量 pull", { count: ids.length });
    const repositories = readRepositories();
    const map = new Map(repositories.map((repo) => [repo.id, repo]));
    const results = [];
    for (const id of ids) {
      const repo = map.get(id);
      if (!repo) {
        results.push({ id, success: false, message: "仓库不存在" });
        continue;
      }
      try {
        const git = simpleGit({ baseDir: repo.localPath });
        await git.pull();
        logger.step("单仓 pull 成功", { repoId: id, repoName: repo.name });
        results.push({ id, success: true });
      } catch (error) {
        logger.error("单仓 pull 失败", { repoId: id, repoName: repo.name, reason: error.message });
        results.push({ id, success: false, message: error.message });
      }
    }
    logger.finalize("success");
    return res.json({ success: true, data: results });
  } catch (error) {
    logger.error(`批量 pull 失败：${error.message}`);
    logger.finalize("failed");
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/logs/list", (req, res) => {
  const { repoId, status, type, limit = 100 } = req.query;
  const max = Math.min(Math.max(Number(limit || 100), 1), 500);
  let logs = readLogs();
  if (repoId) logs = logs.filter((item) => item.repoId === repoId);
  if (status) logs = logs.filter((item) => item.status === status);
  if (type) logs = logs.filter((item) => item.type === type);
  return res.json({ success: true, data: logs.slice(0, max) });
});

router.post("/clone", async (req, res) => {
  try {
    const { remoteUrl, targetPath, description = "", tags = [] } = req.body || {};
    if (!remoteUrl || !targetPath) {
      return res.status(400).json({ success: false, message: "remoteUrl 和 targetPath 必填" });
    }
    const absolutePath = path.resolve(targetPath);
    const git = simpleGit();
    await git.clone(remoteUrl, absolutePath);
    const scanned = await scanRepository(absolutePath, remoteUrl);
    const repositories = readRepositories();
    const now = new Date().toISOString();
    const created = {
      id: uuidv4(),
      ...scanned,
      description,
      tags: Array.isArray(tags) ? tags : [],
      addedAt: now,
      lastScannedAt: now,
    };
    repositories.push(created);
    writeRepositories(repositories);
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
