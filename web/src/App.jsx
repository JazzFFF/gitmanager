import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import {
  ActionMenu,
  ConfirmModal,
  PathChips,
  StatusBadge,
  ToastStack,
} from "./uiBits";

const ACCESS_TOKEN_KEY = "huaze_access_token";

const DETAIL_TABS = [
  { key: "overview", label: "概览" },
  { key: "branches", label: "分支" },
  { key: "status", label: "工作区" },
  { key: "gitignore", label: ".gitignore" },
  { key: "logs", label: "操作日志" },
  { key: "license", label: "许可证" },
  { key: "tech", label: "技术栈" },
  { key: "remotes", label: "远程" },
  { key: "commits", label: "Commits" },
  { key: "readme", label: "README" },
  { key: "tree", label: "文件树" },
];

const NAV_GROUPS = [
  {
    title: "工作台",
    items: [
      { key: "repos", label: "仓库列表", desc: "管理本地仓库" },
      { key: "tasks", label: "任务中心", desc: "远程批量与磁盘扫描" },
    ],
  },
  {
    title: "入库",
    items: [
      { key: "add-local", label: "本地添加", desc: "添加单个本地仓库" },
      { key: "disk-scan", label: "磁盘扫描", desc: "扫描磁盘批量导入" },
      { key: "remote", label: "互联网仓库", desc: "拉取与批量同步" },
    ],
  },
  {
    title: "资产",
    items: [{ key: "tags", label: "标签分组", desc: "标签管理与批量打标" }],
  },
  {
    title: "运维",
    items: [
      { key: "scheduler", label: "定时更新", desc: "全局开关与运行历史" },
      { key: "stats", label: "数据统计", desc: "分布与健康指标" },
      { key: "audit", label: "审计日志", desc: "全局操作记录" },
    ],
  },
  {
    title: "系统",
    items: [
      { key: "credentials", label: "凭证与环境", desc: "代理与认证提示" },
      { key: "settings", label: "设置", desc: "更新策略与访问令牌" },
      { key: "about", label: "关于", desc: "版本与备份" },
    ],
  },
];

const NAV_FLAT = NAV_GROUPS.flatMap((group) => group.items);

function App() {
  const [view, setView] = useState("repos");
  const [repositories, setRepositories] = useState([]);
  const [stats, setStats] = useState(null);
  const [formData, setFormData] = useState({
    localPath: "",
    description: "",
  });
  const [diskScanForm, setDiskScanForm] = useState({
    rootPath: "",
    maxDepth: 6,
  });
  const [diskDrives, setDiskDrives] = useState([]);
  const [diskScanTask, setDiskScanTask] = useState(null);
  const [diskScanSelectedPaths, setDiskScanSelectedPaths] = useState([]);
  const [remoteForm, setRemoteForm] = useState({
    remoteUrl: "",
    targetPath: "",
    folderName: "",
    description: "",
    mode: "sync",
  });
  const [batchRemoteInput, setBatchRemoteInput] = useState("");
  const [batchTargetPath, setBatchTargetPath] = useState("");
  const [pullTasks, setPullTasks] = useState([]);
  const [taskDetailModal, setTaskDetailModal] = useState({ open: false, task: null });
  const [taskEditModal, setTaskEditModal] = useState({
    open: false,
    taskId: "",
    targetPath: "",
    mode: "sync",
    description: "",
  });
  const [selectedPullTaskIds, setSelectedPullTaskIds] = useState([]);
  const [scheduler, setScheduler] = useState({
    autoPullEnabled: false,
    intervalMinutes: 60,
    lastRunAt: null,
    lastRunSummary: null,
  });
  const [keyword, setKeyword] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [riskFilter, setRiskFilter] = useState("");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [message, setMessageBanner] = useState("");
  const [toasts, setToasts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyMap, setBusyMap] = useState({});
  const [folderDialogBusy, setFolderDialogBusy] = useState(false);
  const folderDialogLockRef = useRef(false);
  const taskPollTimersRef = useRef({});
  const diskScanPollRef = useRef(null);
  const toastIdRef = useRef(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [sortConfig, setSortConfig] = useState({ key: "index", order: "asc" });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [actionMenuRepoId, setActionMenuRepoId] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    mode: "remove",
    repo: null,
  });
  const [duplicates, setDuplicates] = useState(null);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [tagsList, setTagsList] = useState([]);
  const [tagBatchForm, setTagBatchForm] = useState({ tags: "", mode: "add" });
  const [tasksCenter, setTasksCenter] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [credentials, setCredentials] = useState(null);
  const [settingsForm, setSettingsForm] = useState({
    updateStrategy: "ff-only",
    allowStash: false,
    skipIfDirty: true,
    maxWorkers: 6,
    defaultScanDepth: 6,
    accessToken: "",
    notifyOnTaskDone: true,
    httpProxy: "",
    httpsProxy: "",
    recentPaths: [],
  });
  const [columns, setColumns] = useState([
    { key: "index", label: "序号", width: 70, sortable: true },
    { key: "select", label: "选择", width: 70, sortable: false },
    { key: "name", label: "仓库名", width: 180, sortable: true },
    { key: "gitStatus", label: "Git状态", width: 130, sortable: true },
    { key: "diskSize", label: "磁盘占用", width: 120, sortable: true },
    { key: "description", label: "备注", width: 180, sortable: true },
    { key: "license", label: "协议", width: 130, sortable: true },
    { key: "branch", label: "分支", width: 120, sortable: true },
    { key: "language", label: "语言", width: 110, sortable: true },
    { key: "updateResult", label: "更新结果", width: 180, sortable: true },
    { key: "updateTime", label: "更新时间", width: 180, sortable: true },
    { key: "schedule", label: "定时更新", width: 180, sortable: false },
    { key: "path", label: "路径", width: 260, sortable: true },
    { key: "actions", label: "操作", width: 220, sortable: false },
  ]);
  const [detailRepo, setDetailRepo] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [scheduleModal, setScheduleModal] = useState({
    open: false,
    repo: null,
    enabled: false,
    mode: "interval",
    intervalMinutes: 60,
    timeOfDay: "09:00",
    weekday: 0,
    dayOfMonth: 1,
    everyDays: 1,
    onceAt: "",
    startDate: "",
  });
  const [detailData, setDetailData] = useState({
    logs: [],
    license: null,
    commits: [],
    readme: null,
    tree: [],
    branches: [],
    statusSummary: null,
    gitignore: null,
  });

  function dismissToast(id) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }

  function pushToast(toastMessage, type = "info") {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev, { id, message: toastMessage, type }]);
    setTimeout(() => dismissToast(id), 4200);
  }

  function setMessage(toastMessage) {
    setMessageBanner(toastMessage);
    if (!toastMessage) return;
    const type = /失败|错误|超时|无法|请先|请至少|请填写|请勾选|未获取|异常/.test(toastMessage)
      ? "error"
      : /成功|完成|已|打开/.test(toastMessage)
        ? "success"
        : "info";
    pushToast(toastMessage, type);
  }

  function notify(toastMessage, type = "info") {
    setMessageBanner(toastMessage);
    pushToast(toastMessage, type);
  }

  async function request(url, options = {}) {
    const { timeoutMs = 8000, ...fetchOptions } = options;
    let response;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const token = localStorage.getItem(ACCESS_TOKEN_KEY) || "";
    const headers = {
      "Content-Type": "application/json",
      ...(fetchOptions.headers || {}),
    };
    if (token) headers["X-Access-Token"] = token;
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("请求超时，请检查后端服务是否正常（http://localhost:8050）");
      }
      throw new Error("无法连接后端服务（http://localhost:8050），请先启动后端");
    } finally {
      clearTimeout(timeoutId);
    }

    let data;
    try {
      data = await response.json();
    } catch (error) {
      throw new Error("后端返回数据格式异常");
    }

    if (!response.ok || !data.success) {
      throw new Error(data.message || "请求失败");
    }
    return data.data;
  }

  function resolvePickedPath(data) {
    if (!data) return "";
    if (typeof data.path === "string") return data.path.trim();
    if (typeof data.selectedPath === "string") return data.selectedPath.trim();
    if (typeof data === "string") return data.trim();
    return "";
  }

  function isBusy(key) {
    return Boolean(busyMap[key]);
  }

  async function runWithBusy(key, action) {
    setBusyMap((prev) => ({ ...prev, [key]: true }));
    try {
      return await action();
    } finally {
      setBusyMap((prev) => ({ ...prev, [key]: false }));
    }
  }

  async function loadRepositories() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (keyword) params.set("search", keyword);
      if (languageFilter) params.set("language", languageFilter);
      if (riskFilter) params.set("riskLevel", riskFilter);
      const data = await request(`/api/repositories?${params.toString()}`);
      setRepositories(data);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function loadStats() {
    setLoading(true);
    try {
      const data = await request("/api/stats");
      setStats(data);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function loadScheduler() {
    try {
      const data = await request("/api/scheduler");
      setScheduler(data);
      setSettingsForm((prev) => ({
        ...prev,
        updateStrategy: data.updateStrategy || "ff-only",
        allowStash: Boolean(data.allowStash),
        skipIfDirty: data.skipIfDirty !== false,
        maxWorkers: Number(data.maxWorkers || 6),
        defaultScanDepth: Number(data.defaultScanDepth || 6),
        accessToken: data.accessToken || localStorage.getItem(ACCESS_TOKEN_KEY) || "",
        notifyOnTaskDone: data.notifyOnTaskDone !== false,
        httpProxy: data.httpProxy || "",
        httpsProxy: data.httpsProxy || "",
        recentPaths: Array.isArray(data.recentPaths) ? data.recentPaths : [],
      }));
      if (data.defaultScanDepth) {
        setDiskScanForm((prev) => ({ ...prev, maxDepth: Number(data.defaultScanDepth) || prev.maxDepth }));
      }
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function loadTags() {
    try {
      const data = await request("/api/tags");
      setTagsList(Array.isArray(data) ? data : []);
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function loadTasksCenter() {
    try {
      const data = await request("/api/tasks");
      setTasksCenter(data);
      if (Array.isArray(data?.remoteBatchTasks)) {
        setPullTasks(data.remoteBatchTasks);
      }
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function loadAuditLogs() {
    try {
      const data = await request("/api/repositories/logs/list?limit=100");
      setAuditLogs(Array.isArray(data) ? data : []);
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function loadCredentials() {
    try {
      const data = await request("/api/system/credentials");
      setCredentials(data);
      setSettingsForm((prev) => ({
        ...prev,
        httpProxy: data?.proxy?.httpProxy ?? prev.httpProxy,
        httpsProxy: data?.proxy?.httpsProxy ?? prev.httpsProxy,
        recentPaths: Array.isArray(data?.recentPaths) ? data.recentPaths : prev.recentPaths,
      }));
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function loadDuplicates() {
    try {
      const data = await request("/api/repositories/duplicates");
      setDuplicates(Array.isArray(data) ? data : []);
      setShowDuplicates(true);
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleExportRepos(format = "json") {
    try {
      if (format === "csv") {
        const token = localStorage.getItem(ACCESS_TOKEN_KEY) || "";
        const headers = {};
        if (token) headers["X-Access-Token"] = token;
        const resp = await fetch(`/api/repositories/export?format=csv`, { headers });
        if (!resp.ok) throw new Error("导出 CSV 失败");
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "repositories.csv";
        a.click();
        URL.revokeObjectURL(url);
        notify("已导出 CSV", "success");
        return;
      }
      const data = await request("/api/repositories/export?format=json");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "repositories.json";
      a.click();
      URL.revokeObjectURL(url);
      notify("已导出 JSON", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleBatchRefreshGitStatus() {
    try {
      const ids = selectedIds.length ? selectedIds : repositories.map((r) => r.id);
      await runWithBusy("refreshGitStatus", () =>
        request("/api/repositories/batch/refresh-status", {
          method: "POST",
          body: JSON.stringify({ ids }),
          timeoutMs: 180000,
        }),
      );
      notify(`Git 状态已刷新（${ids.length}）`, "success");
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleSaveSettings(partial = null) {
    const payload = partial || settingsForm;
    try {
      const data = await runWithBusy("saveSettings", () =>
        request("/api/system/settings", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      );
      if (typeof payload.accessToken === "string") {
        if (payload.accessToken) localStorage.setItem(ACCESS_TOKEN_KEY, payload.accessToken);
        else localStorage.removeItem(ACCESS_TOKEN_KEY);
      }
      setScheduler(data);
      setSettingsForm((prev) => ({
        ...prev,
        ...payload,
        recentPaths: Array.isArray(data.recentPaths) ? data.recentPaths : prev.recentPaths,
      }));
      notify("设置已保存", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleBackup() {
    try {
      const data = await runWithBusy("backup", () =>
        request("/api/system/backup", { method: "POST" }),
      );
      notify(data?.backupPath ? `备份完成：${data.backupPath}` : "备份完成", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleToggleFavorite(repo) {
    const next = !(repo.favorite || repo.pinned);
    try {
      await runWithBusy(`favorite:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}`, {
          method: "PUT",
          body: JSON.stringify({ favorite: next, pinned: next }),
        }),
      );
      notify(next ? "已收藏" : "已取消收藏", "success");
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleRefreshRepoStatus(repo) {
    try {
      await runWithBusy(`refreshStatus:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/refresh-status`, { method: "POST" }),
      );
      notify("状态已刷新", "success");
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleRemoteCheck(repo) {
    try {
      const data = await runWithBusy(`remoteCheck:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/remote-check`, { method: "POST", timeoutMs: 30000 }),
      );
      const reachable = data?.reachability?.reachable;
      notify(
        reachable === true ? "远程可达" : reachable === false ? "远程不可达" : "远程检测完成",
        reachable === false ? "error" : "info",
      );
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleExportSingleRepo(repo) {
    try {
      const blob = new Blob([JSON.stringify(repo, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${repo.name || repo.id}-info.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify("已导出单仓信息", "success");
    } catch (error) {
      notify(error.message || "导出失败", "error");
    }
  }

  async function handleBatchTags() {
    const tags = tagBatchForm.tags
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!selectedIds.length) {
      notify("请先勾选仓库", "error");
      return;
    }
    if (!tags.length && tagBatchForm.mode !== "set") {
      notify("请填写标签", "error");
      return;
    }
    try {
      await runWithBusy("batchTags", () =>
        request("/api/repositories/tags/batch", {
          method: "POST",
          body: JSON.stringify({ ids: selectedIds, tags, mode: tagBatchForm.mode }),
        }),
      );
      notify(`标签已${tagBatchForm.mode === "remove" ? "移除" : tagBatchForm.mode === "set" ? "覆盖" : "添加"}`, "success");
      await loadRepositories();
      await loadTags();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleDeleteHistory(startedAt) {
    try {
      const data = await request(`/api/scheduler/history/${encodeURIComponent(startedAt)}`, {
        method: "DELETE",
      });
      setScheduler(data);
      notify("历史记录已删除", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleClearHistory() {
    try {
      const data = await request("/api/scheduler/history", { method: "DELETE" });
      setScheduler(data);
      notify("更新历史已清空", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleCheckoutBranch(branch) {
    if (!detailRepo || !branch) return;
    try {
      const updated = await runWithBusy(`checkout:${detailRepo.id}`, () =>
        request(`/api/repositories/${detailRepo.id}/checkout`, {
          method: "POST",
          body: JSON.stringify({ branch }),
        }),
      );
      setDetailRepo(updated);
      notify(`已切换到分支 ${branch}`, "success");
      await loadRepositories();
      const branches = await request(`/api/repositories/${detailRepo.id}/branches`);
      setDetailData((prev) => ({ ...prev, branches: Array.isArray(branches) ? branches : [] }));
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!formData.localPath.trim()) {
      notify("请填写本地仓库路径", "error");
      return;
    }
    try {
      await runWithBusy("addRepo", async () => {
        await request("/api/repositories", {
          method: "POST",
          body: JSON.stringify(formData),
        });
      });
      setFormData({ localPath: "", description: "" });
      notify("仓库添加成功", "success");
      setView("repos");
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handlePickLocalFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickLocalFolder", () =>
        request("/api/system/select-folder", { timeoutMs: 120000 }),
      );
      const pickedPath = resolvePickedPath(data);
      if (!pickedPath) throw new Error("未获取到有效路径，请重试");
      setFormData((prev) => ({ ...prev, localPath: pickedPath }));
      setMessage(`已选择文件夹：${pickedPath}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      folderDialogLockRef.current = false;
      setFolderDialogBusy(false);
    }
  }

  function stopDiskScanPolling() {
    if (diskScanPollRef.current) {
      clearInterval(diskScanPollRef.current);
      diskScanPollRef.current = null;
    }
  }

  async function loadDiskDrives() {
    try {
      const data = await request("/api/system/list-drives");
      setDiskDrives(Array.isArray(data) ? data : []);
    } catch {
      setDiskDrives([]);
    }
  }

  async function handlePickDiskScanFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickDiskScanFolder", () =>
        request("/api/system/select-folder", { timeoutMs: 120000 }),
      );
      const pickedPath = resolvePickedPath(data);
      if (!pickedPath) throw new Error("未获取到有效路径，请重试");
      setDiskScanForm((prev) => ({ ...prev, rootPath: pickedPath }));
      setMessage(`已选择扫描目录：${pickedPath}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      folderDialogLockRef.current = false;
      setFolderDialogBusy(false);
    }
  }

  async function pollDiskScanTask(taskId) {
    try {
      const task = await request(`/api/repositories/disk-scan/${taskId}`, { timeoutMs: 15000 });
      setDiskScanTask(task);
      if (task.status === "finished") {
        const newPaths = (task.items || [])
          .filter((item) => !item.alreadyExists)
          .map((item) => item.localPath);
        setDiskScanSelectedPaths(newPaths);
        stopDiskScanPolling();
        setMessage(task.message || `扫描完成，发现 ${task.foundCount || 0} 个仓库`);
      } else if (task.status === "failed" || task.status === "cancelled") {
        stopDiskScanPolling();
        setMessage(task.message || `扫描${task.status === "cancelled" ? "已取消" : "失败"}`);
      }
    } catch (error) {
      stopDiskScanPolling();
      setMessage(error.message);
    }
  }

  async function handleStartDiskScan() {
    if (!diskScanForm.rootPath.trim()) {
      setMessage("请先选择要扫描的磁盘或目录");
      return;
    }
    stopDiskScanPolling();
    setDiskScanSelectedPaths([]);
    setDiskScanTask(null);
    try {
      const data = await runWithBusy("diskScanCreate", () =>
        request("/api/repositories/disk-scan", {
          method: "POST",
          timeoutMs: 20000,
          body: JSON.stringify({
            rootPath: diskScanForm.rootPath.trim(),
            maxDepth: Number(diskScanForm.maxDepth) || 6,
          }),
        }),
      );
      const taskId = data?.taskId;
      if (!taskId) throw new Error("未获取到扫描任务 ID");
      setMessage("磁盘扫描已开始，正在查找 Git 仓库...");
      const first = await request(`/api/repositories/disk-scan/${taskId}`, { timeoutMs: 15000 });
      setDiskScanTask(first);
      if (first.status === "finished") {
        const newPaths = (first.items || [])
          .filter((item) => !item.alreadyExists)
          .map((item) => item.localPath);
        setDiskScanSelectedPaths(newPaths);
        setMessage(first.message || `扫描完成，发现 ${first.foundCount || 0} 个仓库`);
        return;
      }
      if (first.status === "failed" || first.status === "cancelled") {
        setMessage(first.message || `扫描${first.status === "cancelled" ? "已取消" : "失败"}`);
        return;
      }
      diskScanPollRef.current = setInterval(() => {
        pollDiskScanTask(taskId);
      }, 1200);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleCancelDiskScan() {
    if (!diskScanTask?.taskId) return;
    try {
      await runWithBusy("diskScanCancel", () =>
        request(`/api/repositories/disk-scan/${diskScanTask.taskId}/cancel`, { method: "POST" }),
      );
      setMessage("已请求取消扫描");
    } catch (error) {
      setMessage(error.message);
    }
  }

  function toggleDiskScanItem(localPath) {
    setDiskScanSelectedPaths((prev) =>
      prev.includes(localPath) ? prev.filter((p) => p !== localPath) : [...prev, localPath],
    );
  }

  function selectAllNewDiskScanItems() {
    const newPaths = (diskScanTask?.items || [])
      .filter((item) => !item.alreadyExists)
      .map((item) => item.localPath);
    setDiskScanSelectedPaths(newPaths);
  }

  function clearDiskScanSelection() {
    setDiskScanSelectedPaths([]);
  }

  async function handleImportDiskScan() {
    if (!diskScanSelectedPaths.length) {
      setMessage("请先勾选要导入的仓库");
      return;
    }
    try {
      const result = await runWithBusy("diskImport", () =>
        request("/api/repositories/disk-import", {
          method: "POST",
          timeoutMs: 300000,
          body: JSON.stringify({
            paths: diskScanSelectedPaths,
            skipExisting: true,
          }),
        }),
      );
      notify(
        result
          ? `导入完成：成功 ${result.importedCount || 0}，跳过 ${result.skippedCount || 0}，失败 ${result.failedCount || 0}`
          : "导入完成",
        Number(result?.failedCount || 0) > 0 ? "error" : "success",
      );
      await loadRepositories();
      await loadScheduler();
      if (diskScanTask?.taskId) {
        const task = await request(`/api/repositories/disk-scan/${diskScanTask.taskId}`, {
          timeoutMs: 15000,
        });
        setDiskScanTask(task);
        const remainNew = (task.items || [])
          .filter((item) => !item.alreadyExists)
          .map((item) => item.localPath);
        setDiskScanSelectedPaths(remainNew);
      }
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleRescan(id) {
    try {
      await runWithBusy(`rescan:${id}`, () => request(`/api/repositories/${id}/scan`, { method: "POST" }));
      setMessage("重新扫描完成");
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleRemoteSync(event) {
    event.preventDefault();
    if (!remoteForm.remoteUrl.trim()) {
      setMessage("请填写远程仓库地址");
      return;
    }
    try {
      await runWithBusy("remoteSync", () =>
        request("/api/remote/sync", {
          method: "POST",
          body: JSON.stringify(remoteForm),
        }),
      );
      setMessage("远程仓库同步完成");
      setRemoteForm({
        remoteUrl: "",
        targetPath: "",
        folderName: "",
        description: "",
        mode: remoteForm.mode,
      });
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      setMessage(error.message);
    }
  }

  function upsertPullTask(task) {
    setPullTasks((prev) => {
      const idx = prev.findIndex((item) => item.taskId === task.taskId);
      if (idx < 0) return [task, ...prev];
      const next = [...prev];
      next[idx] = task;
      return next;
    });
  }

  function removePullTasks(taskIds) {
    const idSet = new Set(taskIds);
    setPullTasks((prev) => prev.filter((task) => !idSet.has(task.taskId)));
    setSelectedPullTaskIds((prev) => prev.filter((id) => !idSet.has(id)));
    setTaskDetailModal((prev) =>
      prev?.task?.taskId && idSet.has(prev.task.taskId) ? { open: false, task: null } : prev,
    );
  }

  function stopTaskPolling(taskId) {
    const timer = taskPollTimersRef.current[taskId];
    if (timer) {
      clearInterval(timer);
      delete taskPollTimersRef.current[taskId];
    }
  }

  async function fetchTaskDetail(taskId) {
    try {
      const task = await request(`/api/remote/batch-sync/${taskId}`);
      upsertPullTask(task);
      if (task.status === "finished" || task.status === "failed") {
        stopTaskPolling(taskId);
        await loadRepositories();
      }
    } catch (error) {
      stopTaskPolling(taskId);
      setMessage(error.message);
    }
  }

  async function loadPullTasks() {
    try {
      const tasks = await request("/api/remote/batch-sync/list");
      setPullTasks(Array.isArray(tasks) ? tasks : []);
      (Array.isArray(tasks) ? tasks : []).forEach((task) => {
        if (task?.taskId && task.status === "running" && !taskPollTimersRef.current[task.taskId]) {
          const timer = setInterval(() => {
            fetchTaskDetail(task.taskId);
          }, 2000);
          taskPollTimersRef.current[task.taskId] = timer;
        }
      });
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleStartBatchRemoteSync() {
    const remoteUrls = batchRemoteInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!remoteUrls.length) {
      setMessage("请至少输入一个仓库地址（每行一个）");
      return;
    }
    try {
      const created = await runWithBusy("batchRemoteSyncCreate", () =>
        request("/api/remote/batch-sync", {
          method: "POST",
          body: JSON.stringify({
            remoteUrls,
            targetPath: batchTargetPath || remoteForm.targetPath,
            mode: remoteForm.mode,
            description: remoteForm.description,
          }),
          timeoutMs: 20000,
        }),
      );
      const taskId = created?.taskId;
      if (!taskId) throw new Error("任务创建失败");
      setMessage(`批量拉取任务已创建，共 ${remoteUrls.length} 个仓库`);
      setBatchRemoteInput("");
      await fetchTaskDetail(taskId);
      const timer = setInterval(() => {
        fetchTaskDetail(taskId);
      }, 2000);
      taskPollTimersRef.current[taskId] = timer;
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleCancelPullTask(taskId) {
    try {
      await request(`/api/remote/batch-sync/${taskId}/cancel`, { method: "POST" });
      setMessage("已请求取消任务");
      await fetchTaskDetail(taskId);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handlePickBatchFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickBatchFolder", () =>
        request("/api/system/select-folder", { timeoutMs: 120000 }),
      );
      const pickedPath = resolvePickedPath(data);
      if (!pickedPath) throw new Error("未获取到有效路径，请重试");
      setBatchTargetPath(pickedPath);
      setMessage(`已选择文件夹：${pickedPath}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      folderDialogLockRef.current = false;
      setFolderDialogBusy(false);
    }
  }

  function toggleSelectPullTask(taskId) {
    setSelectedPullTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  }

  async function handleDeletePullTask(task) {
    const confirmed = window.confirm(`确认删除任务 ${task.taskId.slice(0, 8)} 吗？`);
    if (!confirmed) return;
    try {
      await request(`/api/remote/batch-sync/${task.taskId}/delete`, { method: "DELETE" });
      removePullTasks([task.taskId]);
      setMessage("任务已删除");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleDeleteSelectedPullTasks() {
    if (!selectedPullTaskIds.length) {
      setMessage("请先选择任务");
      return;
    }
    const confirmed = window.confirm(`确认批量删除 ${selectedPullTaskIds.length} 个任务吗？`);
    if (!confirmed) return;
    try {
      const data = await request("/api/remote/batch-sync/delete", {
        method: "DELETE",
        body: JSON.stringify({ taskIds: selectedPullTaskIds }),
      });
      const deleted = data?.deleted || [];
      removePullTasks(deleted);
      const skipped = data?.skipped || [];
      if (skipped.length) {
        setMessage(`已删除 ${deleted.length} 个，${skipped.length} 个未删除（可能运行中）`);
      } else {
        setMessage(`已删除 ${deleted.length} 个任务`);
      }
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleRetryFailedTask(task) {
    try {
      const remoteUrls = (task.items || [])
        .filter((item) => item.status === "failed")
        .map((item) => item.remoteUrl)
        .filter(Boolean);
      if (!remoteUrls.length) {
        setMessage("该任务没有失败项可重试");
        return;
      }
      const created = await request(`/api/remote/batch-sync/${task.taskId}/retry-failed`, {
        method: "POST",
        body: JSON.stringify({
          remoteUrls,
          targetPath: batchTargetPath || remoteForm.targetPath,
          mode: remoteForm.mode,
          description: remoteForm.description,
        }),
      });
      const taskId = created?.taskId;
      if (taskId) {
        stopTaskPolling(taskId);
        await fetchTaskDetail(taskId);
        const timer = setInterval(() => {
          fetchTaskDetail(taskId);
        }, 2000);
        taskPollTimersRef.current[taskId] = timer;
      }
      setMessage("失败项已在原任务中重试");
    } catch (error) {
      setMessage(error.message);
    }
  }

  function openTaskDetail(task) {
    setTaskDetailModal({ open: true, task });
  }

  function closeTaskDetail() {
    setTaskDetailModal({ open: false, task: null });
  }

  function openTaskEdit(task) {
    setTaskEditModal({
      open: true,
      taskId: task.taskId,
      targetPath: task.targetPath || "",
      mode: task.mode || "sync",
      description: task.description || "",
    });
  }

  function closeTaskEdit() {
    setTaskEditModal({
      open: false,
      taskId: "",
      targetPath: "",
      mode: "sync",
      description: "",
    });
  }

  function getTaskRepoSummary(task) {
    const urls = (task?.items || []).map((item) => item.remoteUrl).filter(Boolean);
    if (!urls.length) return "暂无";
    if (urls.length === 1) return urls[0];
    return `${urls[0]} 等 ${urls.length} 个`;
  }

  async function handlePickTaskEditFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickTaskEditFolder", () =>
        request("/api/system/select-folder", { timeoutMs: 120000 }),
      );
      const pickedPath = resolvePickedPath(data);
      if (!pickedPath) throw new Error("未获取到有效路径，请重试");
      setTaskEditModal((prev) => ({ ...prev, targetPath: pickedPath }));
      setMessage(`已选择文件夹：${pickedPath}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      folderDialogLockRef.current = false;
      setFolderDialogBusy(false);
    }
  }

  async function handleSaveTaskEdit() {
    if (!taskEditModal.taskId) return;
    try {
      await request(`/api/remote/batch-sync/${taskEditModal.taskId}/edit`, {
        method: "POST",
        body: JSON.stringify({
          targetPath: taskEditModal.targetPath,
          mode: taskEditModal.mode,
          description: taskEditModal.description,
        }),
      });
      await loadPullTasks();
      if (taskDetailModal.open && taskDetailModal.task?.taskId === taskEditModal.taskId) {
        await fetchTaskDetail(taskEditModal.taskId);
      }
      closeTaskEdit();
      setMessage("任务配置已更新");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handlePickFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickRemoteFolder", () =>
        request("/api/system/select-folder", { timeoutMs: 120000 }),
      );
      const pickedPath = resolvePickedPath(data);
      if (!pickedPath) throw new Error("未获取到有效路径，请重试");
      setRemoteForm((prev) => ({ ...prev, targetPath: pickedPath }));
      setMessage(`已选择文件夹：${pickedPath}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      folderDialogLockRef.current = false;
      setFolderDialogBusy(false);
    }
  }

  async function saveScheduler(nextScheduler) {
    try {
      setLoading(true);
      const data = await request("/api/scheduler", {
        method: "POST",
        body: JSON.stringify(nextScheduler),
      });
      setScheduler(data);
      notify("定时更新配置已保存", "success");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function runSchedulerNow() {
    try {
      setLoading(true);
      const summary = await request("/api/scheduler/run", { method: "POST" });
      notify(
        `已执行一次拉取更新：成功 ${summary?.successCount || 0}，失败 ${summary?.failCount || 0}`,
        Number(summary?.failCount || 0) > 0 ? "error" : "success",
      );
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleBatchScan() {
    if (!selectedIds.length) {
      setMessage("请先选择仓库");
      return;
    }
    try {
      await runWithBusy("batchScan", () =>
        request("/api/repositories/batch/scan", {
          method: "POST",
          body: JSON.stringify({ ids: selectedIds }),
        }),
      );
      setMessage(`批量扫描完成，共 ${selectedIds.length} 个`);
      setSelectedIds([]);
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleBatchPull() {
    if (!selectedIds.length) {
      setMessage("请先选择仓库");
      return;
    }
    try {
      await runWithBusy("batchPull", () =>
        request("/api/repositories/batch/pull", {
          method: "POST",
          body: JSON.stringify({ ids: selectedIds }),
        }),
      );
      setMessage(`批量 Pull 完成，共 ${selectedIds.length} 个`);
      setSelectedIds([]);
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleRefreshAllStatus() {
    if (!repositories.length) {
      notify("暂无仓库可刷新", "error");
      return;
    }
    const ids = repositories.map((repo) => repo.id).filter(Boolean);
    if (!ids.length) {
      notify("未找到可刷新的仓库", "error");
      return;
    }
    try {
      await runWithBusy("refreshAllStatus", () =>
        request("/api/repositories/batch/refresh-status", {
          method: "POST",
          body: JSON.stringify({ ids }),
          timeoutMs: 180000,
        }),
      );
      notify(`状态已刷新，共 ${ids.length} 个仓库`, "success");
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function copyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Git 地址已复制");
    } catch (error) {
      setMessage("复制失败，请手动复制");
    }
  }

  async function handleOpenPath(localPath) {
    if (!localPath) return;
    try {
      await request("/api/system/open-folder", {
        method: "POST",
        body: JSON.stringify({ path: localPath }),
      });
      setMessage(`已打开文件夹：${localPath}`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  function openConfirmRemove(repo) {
    setConfirmDialog({ open: true, mode: "remove", repo });
    setActionMenuRepoId(null);
  }

  function openConfirmDestroy(repo) {
    setConfirmDialog({ open: true, mode: "destroy", repo });
    setActionMenuRepoId(null);
  }

  function closeConfirmDialog() {
    setConfirmDialog({ open: false, mode: "remove", repo: null });
  }

  async function handleConfirmDialog() {
    const repo = confirmDialog.repo;
    if (!repo) return;
    const mode = confirmDialog.mode;
    closeConfirmDialog();
    if (mode === "destroy") {
      try {
        await runWithBusy(`delete:${repo.id}`, () =>
          request(`/api/repositories/${repo.id}/destroy`, { method: "DELETE" }),
        );
        notify("仓库已删除（含磁盘文件）", "success");
        await loadRepositories();
      } catch (error) {
        notify(error.message, "error");
      }
      return;
    }
    try {
      await runWithBusy(`remove:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}`, { method: "DELETE" }),
      );
      notify("仓库已从列表移除", "success");
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function handleRemoveRepository(id) {
    const repo = repositories.find((r) => r.id === id) || { id, localPath: "" };
    openConfirmRemove(repo);
  }

  async function handleDeleteRepository(id) {
    const repo = repositories.find((r) => r.id === id) || { id, localPath: "" };
    openConfirmDestroy(repo);
  }

  function openScheduleModal(repo) {
    setScheduleModal({
      open: true,
      repo,
      enabled: Boolean(repo.schedule?.enabled),
      mode: repo.schedule?.mode || "interval",
      intervalMinutes: Number(repo.schedule?.intervalMinutes || 60),
      timeOfDay: repo.schedule?.timeOfDay || "09:00",
      weekday: Number(repo.schedule?.weekday ?? 0),
      dayOfMonth: Number(repo.schedule?.dayOfMonth || 1),
      everyDays: Number(repo.schedule?.everyDays || 1),
      onceAt: repo.schedule?.onceAt ? String(repo.schedule.onceAt).slice(0, 16) : "",
      startDate: repo.schedule?.startDate ? String(repo.schedule.startDate).slice(0, 10) : "",
    });
  }

  function closeScheduleModal() {
    setScheduleModal({
      open: false,
      repo: null,
      enabled: false,
      mode: "interval",
      intervalMinutes: 60,
      timeOfDay: "09:00",
      weekday: 0,
      dayOfMonth: 1,
      everyDays: 1,
      onceAt: "",
      startDate: "",
    });
  }

  async function handleConfigSchedule() {
    const repo = scheduleModal.repo;
    if (!repo) return;
    const enabled = Boolean(scheduleModal.enabled);
    const intervalMinutes = Math.max(Number(scheduleModal.intervalMinutes || 60), 1);
    const mode = scheduleModal.mode || "interval";
    const timeOfDay = scheduleModal.timeOfDay || "09:00";
    const weekday = Math.min(Math.max(Number(scheduleModal.weekday || 0), 0), 6);
    const dayOfMonth = Math.min(Math.max(Number(scheduleModal.dayOfMonth || 1), 1), 31);
    const everyDays = Math.max(Number(scheduleModal.everyDays || 1), 1);
    const onceAt = scheduleModal.onceAt ? new Date(scheduleModal.onceAt).toISOString() : null;
    const startDate = scheduleModal.startDate
      ? new Date(`${scheduleModal.startDate}T00:00:00`).toISOString()
      : null;
    try {
      await runWithBusy(`scheduleSave:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/schedule`, {
          method: "POST",
          body: JSON.stringify({
            enabled,
            mode,
            intervalMinutes,
            timeOfDay,
            weekday,
            dayOfMonth,
            everyDays,
            onceAt,
            startDate,
          }),
        }),
      );
      setMessage(enabled ? "定时更新已启用" : "定时更新已关闭");
      closeScheduleModal();
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleRunSingleSchedule(repo) {
    try {
      notify(`正在智能更新：${repo.name}`, "info");
      let data;
      try {
        data = await runWithBusy(`scheduleRun:${repo.id}`, () =>
          request(`/api/repositories/${repo.id}/smart-update`, {
            method: "POST",
            timeoutMs: 180000,
          }),
        );
      } catch (smartError) {
        await runWithBusy(`scheduleRun:${repo.id}`, () =>
          request(`/api/repositories/${repo.id}/schedule/run`, {
            method: "POST",
            timeoutMs: 120000,
          }),
        );
        notify(smartError.message ? `智能更新不可用，已回退普通更新` : "已执行该仓库更新", "info");
        await loadRepositories();
        return;
      }
      const impact = data?.result?.impact;
      const impactText =
        impact && typeof impact === "object"
          ? Object.entries(impact)
              .map(([k, v]) => `${k}:${v}`)
              .join("，")
          : typeof impact === "string"
            ? impact
            : "";
      const baseMsg = data?.result?.message || "智能更新完成";
      notify(impactText ? `${baseMsg}（影响：${impactText}）` : baseMsg, "success");
      await loadRepositories();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function handleSort(key) {
    if (key === "select" || key === "actions") return;
    setSortConfig((prev) => {
      if (prev.key === key) {
        return { key, order: prev.order === "asc" ? "desc" : "asc" };
      }
      return { key, order: "asc" };
    });
  }

  function getSortValue(repo, key) {
    if (key === "name") return repo.name || "";
    if (key === "gitStatus") return repo.gitStatus?.syncState || "";
    if (key === "diskSize") return Number(repo.sizeInfo?.totalSizeMB || 0);
    if (key === "description") return repo.description || "";
    if (key === "license") return repo.licenseInfo?.licenseType || "";
    if (key === "branch") return repo.gitInfo?.currentBranch || "";
    if (key === "language") return repo.language || "";
    if (key === "updateResult") {
      if (repo.schedule?.lastResult?.success === true) return "成功";
      if (repo.schedule?.lastResult?.success === false) return `失败 ${repo.schedule?.lastResult?.message || ""}`.trim();
      return "未更新";
    }
    if (key === "updateTime") return repo.schedule?.lastRunAt || repo.lastScannedAt || "";
    if (key === "path") return repo.localPath || "";
    return "";
  }

  function renderScheduleText(schedule) {
    if (!schedule?.enabled) return "未启用";
    const mode = schedule?.mode || "interval";
    if (mode === "interval") return `每 ${schedule?.intervalMinutes || 60} 分钟`;
    if (mode === "daily") return `每天 ${schedule?.timeOfDay || "09:00"}`;
    if (mode === "weekly") {
      const weekNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      return `每周 ${weekNames[Number(schedule?.weekday || 0)]} ${schedule?.timeOfDay || "09:00"}`;
    }
    if (mode === "monthly") return `每月 ${schedule?.dayOfMonth || 1} 日 ${schedule?.timeOfDay || "09:00"}`;
    if (mode === "every_days") return `每 ${schedule?.everyDays || 1} 天 ${schedule?.timeOfDay || "09:00"}`;
    if (mode === "once") return schedule?.onceAt ? `指定时间 ${new Date(schedule.onceAt).toLocaleString()}` : "指定时间";
    return "未启用";
  }

  function getScheduleModeInfo(mode) {
    if (mode === "interval") return { icon: "⏱️", label: "按分钟间隔执行，适合高频同步" };
    if (mode === "daily") return { icon: "📅", label: "每天固定时间执行一次" };
    if (mode === "weekly") return { icon: "🗓️", label: "每周指定星期与时间执行" };
    if (mode === "monthly") return { icon: "🗓️", label: "每月指定日期与时间执行" };
    if (mode === "every_days") return { icon: "🔁", label: "以起始日期为基准，每 N 天执行" };
    if (mode === "once") return { icon: "🎯", label: "只在指定时间执行一次" };
    return { icon: "⚙️", label: "请先选择更新策略" };
  }

  function getScheduleModeMeta(schedule) {
    if (!schedule?.enabled) return { label: "未启用", className: "schedule-tag-disabled" };
    const mode = schedule?.mode || "interval";
    if (mode === "interval") return { label: "间隔", className: "schedule-tag-interval" };
    if (mode === "daily") return { label: "每天", className: "schedule-tag-daily" };
    if (mode === "weekly") return { label: "每周", className: "schedule-tag-weekly" };
    if (mode === "monthly") return { label: "每月", className: "schedule-tag-monthly" };
    if (mode === "every_days") return { label: "每N天", className: "schedule-tag-every-days" };
    if (mode === "once") return { label: "一次", className: "schedule-tag-once" };
    return { label: "未启用", className: "schedule-tag-disabled" };
  }

  function startResize(columnKey, event) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const current = columns.find((item) => item.key === columnKey);
    if (!current) return;
    const startWidth = current.width;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function onMove(moveEvent) {
      const delta = moveEvent.clientX - startX;
      const nextWidth = Math.max(startWidth + delta, 70);
      setColumns((prev) =>
        prev.map((item) => (item.key === columnKey ? { ...item, width: nextWidth } : item)),
      );
    }

    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function loadDetail(repo, tab = activeTab) {
    setDetailRepo(repo);
    setActiveTab(tab);
    try {
      if (tab === "license") {
        const data = await request(`/api/repositories/${repo.id}/license-detail`);
        setDetailData((prev) => ({ ...prev, license: data }));
      }
      if (tab === "logs") {
        const data = await request(`/api/repositories/logs/list?repoId=${repo.id}&limit=50`);
        setDetailData((prev) => ({ ...prev, logs: data }));
      }
      if (tab === "commits") {
        const data = await request(`/api/repositories/${repo.id}/log?count=20`);
        setDetailData((prev) => ({ ...prev, commits: data }));
      }
      if (tab === "readme") {
        const data = await request(`/api/repositories/${repo.id}/readme`);
        setDetailData((prev) => ({ ...prev, readme: data }));
      }
      if (tab === "tree") {
        const data = await request(`/api/repositories/${repo.id}/tree`);
        setDetailData((prev) => ({ ...prev, tree: data }));
      }
      if (tab === "branches") {
        const data = await request(`/api/repositories/${repo.id}/branches`);
        setDetailData((prev) => ({ ...prev, branches: Array.isArray(data) ? data : [] }));
      }
      if (tab === "status") {
        const data = await request(`/api/repositories/${repo.id}/status-summary`);
        setDetailData((prev) => ({ ...prev, statusSummary: data }));
      }
      if (tab === "gitignore") {
        const data = await request(`/api/repositories/${repo.id}/gitignore`);
        setDetailData((prev) => ({ ...prev, gitignore: data }));
      }
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function switchDetailTab(tab) {
    if (!detailRepo) return;
    setActiveTab(tab);
    if (
      (tab === "license" && !detailData.license) ||
      (tab === "logs" && !detailData.logs.length) ||
      (tab === "commits" && !detailData.commits.length) ||
      (tab === "readme" && detailData.readme === null) ||
      (tab === "tree" && !detailData.tree.length) ||
      (tab === "branches" && !detailData.branches.length) ||
      (tab === "status" && detailData.statusSummary === null) ||
      (tab === "gitignore" && detailData.gitignore === null)
    ) {
      await loadDetail(detailRepo, tab);
    }
  }

  function closeDetail() {
    setDetailRepo(null);
    setActiveTab("overview");
    setDetailData({
      logs: [],
      license: null,
      commits: [],
      readme: null,
      tree: [],
      branches: [],
      statusSummary: null,
      gitignore: null,
    });
  }

  function renderTree(nodes, depth = 0) {
    if (!nodes?.length) return null;
    return (
      <ul className="tree-list">
        {nodes.map((node, idx) => (
          <li key={`${node.name}-${idx}`} style={{ paddingLeft: `${depth * 10}px` }}>
            {node.type === "directory" ? "📁" : "📄"} {node.name}
            {node.children?.length ? renderTree(node.children, depth + 1) : null}
          </li>
        ))}
      </ul>
    );
  }

  function renderDistribution(title, dataMap) {
    const entries = Object.entries(dataMap || {});
    const total = entries.reduce((sum, [, count]) => sum + count, 0) || 1;
    return (
      <div className="stats-card">
        <h3>{title}</h3>
        <div className="stats-list">
          {entries.map(([name, count]) => {
            const percent = Math.round((count / total) * 100);
            return (
              <div key={name} className="stats-item">
                <span>{name}</span>
                <span>{count}</span>
                <div className="bar-bg">
                  <div className="bar-fill" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
          {!entries.length ? <p className="muted">暂无数据</p> : null}
        </div>
      </div>
    );
  }

  useEffect(() => {
    loadRepositories();
    loadScheduler();
    loadPullTasks();
    loadDiskDrives();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      Object.values(taskPollTimersRef.current).forEach((timer) => clearInterval(timer));
      taskPollTimersRef.current = {};
      stopDiskScanPolling();
    };
  }, []);

  useEffect(() => {
    if (!taskDetailModal.open || !taskDetailModal.task?.taskId) return;
    const latest = pullTasks.find((task) => task.taskId === taskDetailModal.task.taskId);
    if (latest) {
      setTaskDetailModal((prev) => ({ ...prev, task: latest }));
    }
  }, [pullTasks, taskDetailModal.open, taskDetailModal.task?.taskId]);

  const repositoryCountText = useMemo(() => `共 ${repositories.length} 个仓库`, [repositories]);
  const languageOptions = useMemo(() => {
    const set = new Set();
    repositories.forEach((r) => {
      if (r.language) set.add(r.language);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [repositories]);
  const recentPaths = settingsForm.recentPaths || scheduler.recentPaths || [];
  const sortedRepositories = useMemo(() => {
    let list = [...repositories];
    if (favoriteOnly) {
      list = list.filter((r) => r.favorite || r.pinned);
    }
    if (!sortConfig?.key || sortConfig.key === "index") return list;
    list.sort((a, b) => {
      const rawA = getSortValue(a, sortConfig.key);
      const rawB = getSortValue(b, sortConfig.key);
      const bothNumber = typeof rawA === "number" && typeof rawB === "number";
      if (bothNumber) {
        if (rawA < rawB) return sortConfig.order === "asc" ? -1 : 1;
        if (rawA > rawB) return sortConfig.order === "asc" ? 1 : -1;
        return 0;
      }
      const av = String(rawA).toLowerCase();
      const bv = String(rawB).toLowerCase();
      if (av < bv) return sortConfig.order === "asc" ? -1 : 1;
      if (av > bv) return sortConfig.order === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }, [repositories, sortConfig, favoriteOnly]);
  const totalPages = Math.max(Math.ceil(sortedRepositories.length / pageSize), 1);
  const pagedRepositories = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRepositories.slice(start, start + pageSize);
  }, [sortedRepositories, currentPage, pageSize]);

  const currentNav = NAV_FLAT.find((item) => item.key === view) || NAV_FLAT[0];

  async function navigateTo(nextView) {
    setView(nextView);
    setActionMenuRepoId(null);
    if (nextView === "stats") await loadStats();
    if (nextView === "repos") await loadRepositories();
    if (nextView === "scheduler") await loadScheduler();
    if (nextView === "remote") await loadPullTasks();
    if (nextView === "tasks") {
      await loadTasksCenter();
      await loadPullTasks();
    }
    if (nextView === "tags") {
      await loadTags();
      await loadRepositories();
    }
    if (nextView === "audit") await loadAuditLogs();
    if (nextView === "credentials") await loadCredentials();
    if (nextView === "settings" || nextView === "add-local" || nextView === "disk-scan" || nextView === "about") {
      await loadScheduler();
    }
  }

  return (
    <div className="app-shell">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <ConfirmModal
        open={confirmDialog.open}
        title={confirmDialog.mode === "destroy" ? "删除仓库（含磁盘）" : "从列表移除"}
        message={
          confirmDialog.mode === "destroy"
            ? "将删除列表记录和磁盘中的仓库文件，且不可恢复。请确认路径无误。"
            : "仅从列表移除该仓库，不会删除磁盘文件。"
        }
        path={confirmDialog.repo?.localPath}
        confirmLabel={confirmDialog.mode === "destroy" ? "确认删除磁盘" : "确认移除"}
        danger={confirmDialog.mode === "destroy"}
        onConfirm={handleConfirmDialog}
        onCancel={closeConfirmDialog}
      />
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">HG</div>
          <div>
            <strong>HuazeGitManager</strong>
            <p>Git 管理平台</p>
          </div>
        </div>
        <nav className="sidebar-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="nav-group">
              <div className="nav-group-title">{group.title}</div>
              {group.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={view === item.key ? "nav-item active" : "nav-item"}
                  onClick={() => navigateTo(item.key)}
                >
                  <span className="nav-item-label">{item.label}</span>
                  <span className="nav-item-desc">{item.desc}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span>仓库 {repositories.length}</span>
          <span>端口 8050</span>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h1>{currentNav.label}</h1>
            <p>{currentNav.desc}</p>
          </div>
          <div className="topbar-meta">
            <span className="meta-pill">{repositoryCountText}</span>
            {loading ? <span className="meta-pill">加载中...</span> : null}
          </div>
        </header>

        <main className="content">
          {message ? <p className="message">{message}</p> : null}

          {view === "add-local" ? (
          <section className="panel">
        <h2>添加仓库</h2>
        <PathChips
          paths={recentPaths}
          onPick={(path) => setFormData((prev) => ({ ...prev, localPath: path }))}
        />
        <form onSubmit={handleSubmit} className="form form-grid-3">
          <input
            value={formData.localPath}
            onChange={(event) =>
              setFormData((prev) => ({ ...prev, localPath: event.target.value }))
            }
            placeholder="本地仓库路径（例如：D:/code/react）"
            className="field-span-2"
          />
          <button type="button" onClick={handlePickLocalFolder} disabled={folderDialogBusy || isBusy("pickLocalFolder")}>
            选择文件夹
          </button>
          <input
            value={formData.description}
            onChange={(event) =>
              setFormData((prev) => ({ ...prev, description: event.target.value }))
            }
            placeholder="备注（可选，不填则自动提取项目说明）"
            className="field-span-2"
          />
          <button type="submit" disabled={isBusy("addRepo")}>
            {isBusy("addRepo") ? "处理中..." : "添加并扫描"}
          </button>
        </form>
          </section>
          ) : null}

          {view === "disk-scan" ? (
          <section className="panel">
            <h2>磁盘扫描导入</h2>
            <p className="muted">选择磁盘或目录，自动扫描其中的 Git / Gitee 仓库，并批量整理到仓库列表。</p>
            <PathChips
              paths={recentPaths}
              onPick={(path) => setDiskScanForm((prev) => ({ ...prev, rootPath: path }))}
            />
            <div className="disk-scan-form">
              <input
                value={diskScanForm.rootPath}
                onChange={(event) =>
                  setDiskScanForm((prev) => ({ ...prev, rootPath: event.target.value }))
                }
                placeholder="扫描根目录（例如：D:/ 或 D:/code）"
              />
              <button
                type="button"
                onClick={handlePickDiskScanFolder}
                disabled={folderDialogBusy || isBusy("pickDiskScanFolder")}
              >
                选择目录
              </button>
              <label className="disk-depth-field">
                <span>扫描深度</span>
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={diskScanForm.maxDepth}
                  onChange={(event) =>
                    setDiskScanForm((prev) => ({
                      ...prev,
                      maxDepth: Math.max(1, Math.min(12, Number(event.target.value) || 6)),
                    }))
                  }
                />
              </label>
              <button
                type="button"
                onClick={handleStartDiskScan}
                disabled={isBusy("diskScanCreate") || diskScanTask?.status === "running"}
              >
                {diskScanTask?.status === "running" || isBusy("diskScanCreate") ? "扫描中..." : "开始扫描"}
              </button>
              {diskScanTask?.status === "running" ? (
                <button type="button" className="ghost-btn" onClick={handleCancelDiskScan}>
                  取消扫描
                </button>
              ) : null}
            </div>
            {diskDrives.length ? (
              <div className="disk-drive-row">
                <span className="muted">快捷磁盘：</span>
                {diskDrives.map((drive) => (
                  <button
                    key={drive.path}
                    type="button"
                    className="ghost-btn disk-drive-btn"
                    onClick={() =>
                      setDiskScanForm((prev) => ({ ...prev, rootPath: drive.path }))
                    }
                  >
                    {drive.label}
                  </button>
                ))}
              </div>
            ) : null}
            {diskScanTask ? (
              <div className="disk-scan-result">
                <p className="muted">
                  状态：{diskScanTask.status} ｜ 已扫描目录 {diskScanTask.scannedDirs || 0} ｜
                  发现仓库 {diskScanTask.foundCount || 0} ｜ 可导入 {diskScanTask.newCount || 0} ｜
                  已存在 {diskScanTask.existsCount || 0}
                </p>
                {(diskScanTask.items || []).length ? (
                  <>
                    <div className="batch-sync-actions">
                      <button type="button" className="ghost-btn" onClick={selectAllNewDiskScanItems}>
                        全选新增项
                      </button>
                      <button type="button" className="ghost-btn" onClick={clearDiskScanSelection}>
                        清空选择
                      </button>
                      <button
                        type="button"
                        onClick={handleImportDiskScan}
                        disabled={!diskScanSelectedPaths.length || isBusy("diskImport")}
                      >
                        {isBusy("diskImport")
                          ? "导入中..."
                          : `导入选中（${diskScanSelectedPaths.length}）`}
                      </button>
                    </div>
                    <div className="table-wrap">
                      <table className="repo-table">
                        <thead>
                          <tr>
                            <th style={{ width: "56px" }}>选择</th>
                            <th style={{ width: "180px" }}>仓库名</th>
                            <th>本地路径</th>
                            <th style={{ width: "280px" }}>远程地址</th>
                            <th style={{ width: "100px" }}>状态</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(diskScanTask.items || []).map((item) => {
                            const checked = diskScanSelectedPaths.includes(item.localPath);
                            return (
                              <tr key={item.localPath}>
                                <td>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={item.alreadyExists}
                                    onChange={() => toggleDiskScanItem(item.localPath)}
                                  />
                                </td>
                                <td title={item.name}>{item.name}</td>
                                <td title={item.localPath}>{item.localPath}</td>
                                <td title={item.remoteUrl || ""}>{item.remoteUrl || "-"}</td>
                                <td>
                                  <span className={item.alreadyExists ? "muted" : "risk-low"}>
                                    {item.alreadyExists ? "已存在" : "可导入"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : diskScanTask.status === "finished" ? (
                  <p className="muted">未发现 Git 仓库，可尝试增大扫描深度或更换目录。</p>
                ) : null}
              </div>
            ) : null}
          </section>
          ) : null}

          {view === "remote" ? (
          <section className="panel">
            <h2>互联网仓库</h2>
            <form onSubmit={handleRemoteSync} className="form remote-form remote-form-grid">
              <input
                value={remoteForm.remoteUrl}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, remoteUrl: event.target.value }))
                }
                placeholder="远程仓库地址（例如：https://github.com/user/repo.git）"
                className="field-span-2"
              />
              <input
                value={remoteForm.targetPath}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, targetPath: event.target.value }))
                }
                placeholder="本地目标路径（sync/clone-only 新仓库时必填）"
                className="field-span-2"
              />
              <button type="button" onClick={handlePickFolder} disabled={folderDialogBusy || isBusy("pickRemoteFolder")}>
                选择文件夹
              </button>
              <input
                value={remoteForm.folderName}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, folderName: event.target.value }))
                }
                placeholder="自定义文件夹名（可选）"
              />
              <input
                value={remoteForm.description}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, description: event.target.value }))
                }
                placeholder="备注（可选，不填则自动提取项目说明）"
                className="field-span-2"
              />
              <select
                value={remoteForm.mode}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, mode: event.target.value }))
                }
              >
                <option value="sync">自动同步（存在则更新，不存在则克隆）</option>
                <option value="update-only">仅更新（仓库必须已存在）</option>
                <option value="clone-only">仅克隆（仓库必须不存在）</option>
              </select>
              <button type="submit" disabled={isBusy("remoteSync")}>
                摘取/更新项目
              </button>
            </form>
            <div className="batch-sync-panel">
              <h3>批量拉取任务</h3>
              <div className="batch-path-row">
                <input
                  value={batchTargetPath}
                  onChange={(event) => setBatchTargetPath(event.target.value)}
                  placeholder="批量任务目标路径（可选，不填则使用上方本地目标路径）"
                />
                <button
                  type="button"
                  onClick={handlePickBatchFolder}
                  disabled={folderDialogBusy || isBusy("pickBatchFolder")}
                >
                  选择文件夹
                </button>
              </div>
              <textarea
                className="batch-urls-input"
                value={batchRemoteInput}
                onChange={(event) => setBatchRemoteInput(event.target.value)}
                placeholder={"每行一个仓库地址，例如：\nhttps://github.com/user/repo-a.git\nhttps://github.com/user/repo-b.git"}
              />
              <div className="batch-sync-actions">
                <button
                  type="button"
                  onClick={handleStartBatchRemoteSync}
                  disabled={isBusy("batchRemoteSyncCreate")}
                >
                  {isBusy("batchRemoteSyncCreate") ? "创建任务中..." : "开始批量拉取"}
                </button>
                <button type="button" className="ghost-btn" onClick={loadPullTasks}>
                  刷新任务列表
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={handleDeleteSelectedPullTasks}
                  disabled={!selectedPullTaskIds.length}
                >
                  批量删除任务
                </button>
                <span className="muted">将按任务并发执行，互不影响</span>
              </div>
              {pullTasks.length ? (
                <div className="table-wrap">
                  <table className="repo-table">
                    <thead>
                      <tr>
                        <th style={{ width: "56px" }}>选择</th>
                        <th style={{ width: "360px" }}>仓库地址</th>
                        <th style={{ width: "260px" }}>文件夹路径</th>
                        <th style={{ width: "90px" }}>状态</th>
                        <th style={{ width: "220px" }}>进度</th>
                        <th style={{ width: "170px" }}>成功/失败</th>
                        <th style={{ width: "180px" }}>开始时间</th>
                        <th style={{ width: "180px" }}>结束时间</th>
                        <th style={{ width: "280px" }}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pullTasks.map((task) => (
                        <tr key={task.taskId}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedPullTaskIds.includes(task.taskId)}
                              onChange={() => toggleSelectPullTask(task.taskId)}
                            />
                          </td>
                          <td className="truncate-cell" title={getTaskRepoSummary(task)}>{getTaskRepoSummary(task)}</td>
                          <td className="truncate-cell" title={task.targetPath || "未指定"}>
                            {task.targetPath || "未指定"}
                          </td>
                          <td className={task.status === "finished" ? "risk-low" : task.status === "cancelled" ? "risk-medium" : "muted"}>
                            {task.status === "finished" ? "已完成" : task.status === "cancelled" ? "已取消" : "进行中"}
                          </td>
                          <td>
                            <div className="muted">{task.completed}/{task.total}（{task.progress || 0}%）</div>
                            <div className="bar-bg">
                              <div className="bar-fill" style={{ width: `${task.progress || 0}%` }} />
                            </div>
                          </td>
                          <td>
                            <span className="risk-low">成功 {task.successCount}</span>
                            {" / "}
                            <span className="risk-high">失败 {task.failCount}</span>
                          </td>
                          <td>{task.startedAt ? new Date(task.startedAt).toLocaleString() : "暂无"}</td>
                          <td>{task.endedAt ? new Date(task.endedAt).toLocaleString() : "进行中"}</td>
                          <td>
                            <div className="action-cell">
                              <button type="button" className="ghost-btn" onClick={() => openTaskDetail(task)}>
                                查看详情
                              </button>
                              <button type="button" className="ghost-btn" onClick={() => openTaskEdit(task)}>
                                编辑
                              </button>
                              {task.status === "running" ? (
                                <button type="button" className="ghost-btn" onClick={() => handleCancelPullTask(task.taskId)}>
                                  取消任务
                                </button>
                              ) : null}
                              {Number(task.failCount || 0) > 0 ? (
                                <button type="button" className="ghost-btn" onClick={() => handleRetryFailedTask(task)}>
                                  重试失败项
                                </button>
                              ) : null}
                              {task.status !== "running" ? (
                                <button type="button" className="ghost-btn" onClick={() => handleDeletePullTask(task)}>
                                  删除任务
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </section>
          ) : null}

          {view === "scheduler" ? (
          <section className="panel">
            <h2>定时更新</h2>
            <p className="muted">
              全局开关会驱动后端调度循环，并与各仓库「定时设置」共同生效：全局关闭时不会自动跑；开启后按全局间隔扫描，并执行已启用的单仓计划。
            </p>
            <div className="scheduler-card">
              <div className="scheduler-grid">
                <label className="checkbox-line scheduler-switch">
                  <input
                    type="checkbox"
                    checked={scheduler.autoPullEnabled}
                    onChange={(event) => {
                      const next = { ...scheduler, autoPullEnabled: event.target.checked };
                      setScheduler(next);
                      saveScheduler(next);
                    }}
                  />
                  开启全局定时拉取（驱动后端循环）
                </label>
                <label className="inline-field scheduler-interval">
                  间隔(分钟)
                  <input
                    className="interval-input"
                    type="number"
                    min="1"
                    value={scheduler.intervalMinutes}
                    onChange={(event) =>
                      setScheduler((prev) => ({
                        ...prev,
                        intervalMinutes: Number(event.target.value || 1),
                      }))
                    }
                    onBlur={() => saveScheduler(scheduler)}
                  />
                </label>
                <div className="scheduler-action">
                  <button type="button" onClick={runSchedulerNow} disabled={loading}>
                    立即更新一次
                  </button>
                </div>
              </div>
              <div className="muted">
                上次更新：{scheduler.lastRunAt ? new Date(scheduler.lastRunAt).toLocaleString() : "暂无"}
              </div>
            </div>
            {scheduler.lastRunSummary ? (
              <div className="stats-card">
                <h3>最近一次定时更新结果</h3>
                <p className="muted">
                  开始：{new Date(scheduler.lastRunSummary.startedAt).toLocaleString()}，结束：
                  {new Date(scheduler.lastRunSummary.finishedAt).toLocaleString()}
                </p>
                <p>
                  总数：{scheduler.lastRunSummary.total}，成功：
                  <span className="risk-low"> {scheduler.lastRunSummary.successCount} </span>
                  ，失败：
                  <span className="risk-high"> {scheduler.lastRunSummary.failCount} </span>
                </p>
                <ul className="detail-list">
                  {(scheduler.lastRunSummary.results || []).slice(0, 10).map((item) => (
                    <li key={item.id}>
                      <strong>{item.name}</strong>
                      <p className={item.success ? "risk-low" : "risk-high"}>
                        {item.success ? "成功" : `失败：${item.message || "未知错误"}`}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="stats-card" style={{ marginTop: 12 }}>
              <div className="toolbar">
                <h3 style={{ margin: 0 }}>运行历史</h3>
                <button type="button" className="ghost-btn" onClick={handleClearHistory}>
                  清空历史
                </button>
              </div>
              {(scheduler.runHistory || []).length ? (
                <div className="table-wrap">
                  <table className="repo-table">
                    <thead>
                      <tr>
                        <th>开始时间</th>
                        <th>结束时间</th>
                        <th>成功</th>
                        <th>失败</th>
                        <th>总数</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(scheduler.runHistory || []).map((item, idx) => (
                        <tr key={`${item.startedAt}-${idx}`}>
                          <td>{item.startedAt ? new Date(item.startedAt).toLocaleString() : "-"}</td>
                          <td>{item.finishedAt ? new Date(item.finishedAt).toLocaleString() : "-"}</td>
                          <td className="risk-low">{item.successCount ?? "-"}</td>
                          <td className="risk-high">{item.failCount ?? "-"}</td>
                          <td>{item.total ?? "-"}</td>
                          <td>
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => handleDeleteHistory(item.startedAt)}
                              disabled={!item.startedAt}
                            >
                              删除
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">暂无运行历史</p>
              )}
            </div>
          </section>
          ) : null}

          {view === "repos" ? (
          <section className="panel panel-fill">
        <div className="toolbar">
          <h2>仓库列表</h2>
          <div className="search-row">
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索仓库名称、路径、备注"
            />
            <button type="button" onClick={loadRepositories}>
              搜索
            </button>
            <button
              type="button"
              onClick={handleBatchRefreshGitStatus}
              disabled={isBusy("refreshGitStatus") || !repositories.length}
            >
              {isBusy("refreshGitStatus") ? "刷新中..." : "刷新Git状态"}
            </button>
            <button type="button" className="ghost-btn" onClick={() => handleExportRepos("json")}>
              导出 JSON
            </button>
            <button type="button" className="ghost-btn" onClick={() => handleExportRepos("csv")}>
              导出 CSV
            </button>
            <button type="button" className="ghost-btn" onClick={loadDuplicates}>
              查重
            </button>
            <select value={languageFilter} onChange={(e) => setLanguageFilter(e.target.value)}>
              <option value="">全部语言</option>
              {languageOptions.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
            <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
              <option value="">全部风险</option>
              <option value="low">低风险</option>
              <option value="medium">中风险</option>
              <option value="high">高风险</option>
            </select>
            <label className="checkbox-line">
              <input
                type="checkbox"
                checked={favoriteOnly}
                onChange={(e) => {
                  setFavoriteOnly(e.target.checked);
                  setCurrentPage(1);
                }}
              />
              仅收藏
            </label>
            <button type="button" onClick={handleBatchScan} disabled={isBusy("batchScan") || !selectedIds.length}>
              批量扫描
            </button>
            <button type="button" onClick={handleBatchPull} disabled={isBusy("batchPull") || !selectedIds.length}>
              批量 Pull
            </button>
          </div>
        </div>
        {showDuplicates ? (
          <div className="stats-card" style={{ marginBottom: 12 }}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>重复仓库</h3>
              <button type="button" className="ghost-btn" onClick={() => setShowDuplicates(false)}>
                关闭
              </button>
            </div>
            {(duplicates || []).length ? (
              <ul className="detail-list">
                {duplicates.map((group, idx) => (
                  <li key={idx}>
                    <strong>{group.key || group.remoteUrl || group.name || `组 ${idx + 1}`}</strong>
                    <p className="muted">
                      {(group.items || group.repos || [])
                        .map((r) => r.name || r.localPath || r.id)
                        .join(" · ") || JSON.stringify(group)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">未发现重复项</p>
            )}
          </div>
        ) : null}
        <div className="table-wrap">
          <table className="repo-table">
            <colgroup>
              {columns.map((column) => (
                <col key={column.key} style={{ width: `${column.width}px` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.key} style={{ width: `${column.width}px` }}>
                    <div className="th-content">
                      <button
                        type="button"
                        className={column.sortable ? "sort-btn" : "sort-btn disabled"}
                        onClick={() => (column.sortable ? handleSort(column.key) : null)}
                        disabled={!column.sortable}
                      >
                        {column.label}
                        {sortConfig.key === column.key ? (sortConfig.order === "asc" ? " ▲" : " ▼") : ""}
                      </button>
                      <button
                        type="button"
                        className="resize-handle"
                        aria-label={`调整${column.label}列宽`}
                        onMouseDown={(event) => startResize(column.key, event)}
                        onClick={(event) => event.stopPropagation()}
                      />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pagedRepositories.map((repo, idx) => (
                <tr key={repo.id}>
                  <td>{(currentPage - 1) * pageSize + idx + 1}</td>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(repo.id)}
                      onChange={() => toggleSelect(repo.id)}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`star-btn ${(repo.favorite || repo.pinned) ? "active" : ""}`}
                      title={(repo.favorite || repo.pinned) ? "取消收藏" : "收藏"}
                      onClick={() => handleToggleFavorite(repo)}
                    >
                      ★
                    </button>
                    <span title={repo.name}>{repo.name}</span>
                  </td>
                  <td>
                    <StatusBadge gitStatus={repo.gitStatus} />
                  </td>
                  <td>{Number(repo.sizeInfo?.totalSizeMB || 0)} MB</td>
                  <td className="truncate-cell" title={repo.description || "暂无备注"}>
                    {repo.description || "暂无备注"}
                  </td>
                  <td>{repo.licenseInfo?.licenseType || "无许可证"}</td>
                  <td>{repo.gitInfo?.currentBranch || "unknown"}</td>
                  <td>{repo.language || "未知"}</td>
                  <td>
                    {(() => {
                      if (!repo.schedule?.lastResult) return <span className="muted">未更新</span>;
                      const fullText = repo.schedule.lastResult.success
                        ? "成功"
                        : `失败：${repo.schedule?.lastResult?.message || "未知错误"}`;
                      return (
                        <span
                          className={`truncate-cell ${repo.schedule.lastResult.success ? "risk-low" : "risk-high"}`}
                          title={fullText}
                        >
                          {fullText}
                        </span>
                      );
                    })()}
                  </td>
                  <td>
                    {repo.schedule?.lastRunAt
                      ? new Date(repo.schedule.lastRunAt).toLocaleString()
                      : repo.lastScannedAt
                        ? new Date(repo.lastScannedAt).toLocaleString()
                        : "暂无"}
                  </td>
                  <td>
                    <>
                      {(() => {
                        const modeMeta = getScheduleModeMeta(repo.schedule);
                        return <div className={`schedule-tag ${modeMeta.className}`}>{modeMeta.label}</div>;
                      })()}
                      <div className="muted">{renderScheduleText(repo.schedule)}</div>
                    </>
                  </td>
                  <td className="path-cell">
                    <button
                      type="button"
                      className="path-link-btn"
                      title={repo.localPath}
                      onClick={() => handleOpenPath(repo.localPath)}
                    >
                      {repo.localPath}
                    </button>
                  </td>
                  <td>
                    <div className="action-cell">
                      <button type="button" onClick={() => loadDetail(repo, "overview")}>
                        详情
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRunSingleSchedule(repo)}
                        disabled={isBusy(`scheduleRun:${repo.id}`)}
                      >
                        立即更新
                      </button>
                      <div className="action-menu-wrap">
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() =>
                            setActionMenuRepoId((prev) => (prev === repo.id ? null : repo.id))
                          }
                        >
                          更多
                        </button>
                        <ActionMenu
                          open={actionMenuRepoId === repo.id}
                          onClose={() => setActionMenuRepoId(null)}
                          items={[
                            {
                              key: "refresh",
                              label: "刷新状态",
                              onClick: () => handleRefreshRepoStatus(repo),
                            },
                            {
                              key: "remote",
                              label: "远程检测",
                              onClick: () => handleRemoteCheck(repo),
                            },
                            {
                              key: "schedule",
                              label: "定时设置",
                              onClick: () => openScheduleModal(repo),
                            },
                            {
                              key: "favorite",
                              label: repo.favorite || repo.pinned ? "取消收藏" : "收藏",
                              onClick: () => handleToggleFavorite(repo),
                            },
                            {
                              key: "export",
                              label: "导出单仓信息",
                              onClick: () => handleExportSingleRepo(repo),
                            },
                            {
                              key: "remove",
                              label: "移除",
                              onClick: () => openConfirmRemove(repo),
                            },
                            {
                              key: "destroy",
                              label: "删除（磁盘）",
                              danger: true,
                              onClick: () => openConfirmDestroy(repo),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!pagedRepositories.length && !loading ? <p className="repo-empty">暂无仓库，请先添加本地路径。</p> : null}
        </div>
        <div className="pagination-row">
          <label>
            每页
            <select
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setCurrentPage(1);
              }}
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>
          <button type="button" onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))} disabled={currentPage <= 1}>
            上一页
          </button>
          <span>
            第 {currentPage} / {totalPages} 页
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
            disabled={currentPage >= totalPages}
          >
            下一页
          </button>
        </div>
          </section>
          ) : null}

          {view === "stats" ? (
        <section className="panel">
          <h2>统计面板</h2>
          {stats ? (
            <>
              <div className="stats-overview stats-overview-wide">
                <div className="stats-kpi">
                  <span>仓库总数</span>
                  <strong>{stats.totalCount}</strong>
                </div>
                <div className="stats-kpi">
                  <span>总大小 (MB)</span>
                  <strong>{stats.totalSizeMB}</strong>
                </div>
                <div className="stats-kpi">
                  <span>有改动</span>
                  <strong>{stats.dirtyCount ?? 0}</strong>
                </div>
                <div className="stats-kpi">
                  <span>落后远程</span>
                  <strong>{stats.behindCount ?? 0}</strong>
                </div>
                <div className="stats-kpi">
                  <span>异常/损坏</span>
                  <strong>{stats.brokenCount ?? 0}</strong>
                </div>
                <div className="stats-kpi">
                  <span>收藏</span>
                  <strong>{stats.favoriteCount ?? 0}</strong>
                </div>
              </div>
              <div className="stats-grid">
                {renderDistribution("语言分布", stats.languageDistribution)}
                {renderDistribution("协议分布", stats.licenseDistribution)}
                {renderDistribution("风险分布", stats.riskDistribution)}
                {renderDistribution("项目类型分布", stats.projectTypeDistribution)}
              </div>
              <div className="stats-card">
                <h3>Top 10 大仓库</h3>
                <ul className="detail-list">
                  {(stats.topSizeRepositories || []).map((repo) => (
                    <li key={repo.id}>
                      <strong>{repo.name}</strong>
                      <p className="muted">{repo.sizeMB} MB</p>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <p className="muted">点击左侧「数据统计」后加载数据</p>
          )}
        </section>
          ) : null}

          {view === "tasks" ? (
            <section className="panel">
              <h2>任务中心</h2>
              <p className="muted">
                运行中任务 {tasksCenter?.runningCount ?? 0} ｜ 全局定时：
                {tasksCenter?.scheduler?.autoPullEnabled ? "开启" : "关闭"}
              </p>
              <div className="batch-sync-actions" style={{ marginBottom: 12 }}>
                <button type="button" onClick={loadTasksCenter}>
                  刷新任务
                </button>
                <button type="button" className="ghost-btn" onClick={() => navigateTo("remote")}>
                  去批量拉取
                </button>
                <button type="button" className="ghost-btn" onClick={() => navigateTo("disk-scan")}>
                  去磁盘扫描
                </button>
              </div>
              <div className="stats-card">
                <h3>远程批量任务</h3>
                {(tasksCenter?.remoteBatchTasks || pullTasks || []).length ? (
                  <div className="table-wrap">
                    <table className="repo-table">
                      <thead>
                        <tr>
                          <th>仓库</th>
                          <th>状态</th>
                          <th>进度</th>
                          <th>开始</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(tasksCenter?.remoteBatchTasks || pullTasks).map((task) => (
                          <tr key={task.taskId}>
                            <td className="truncate-cell" title={getTaskRepoSummary(task)}>
                              {getTaskRepoSummary(task)}
                            </td>
                            <td>{task.status}</td>
                            <td>
                              {task.completed}/{task.total}（{task.progress || 0}%）
                            </td>
                            <td>{task.startedAt ? new Date(task.startedAt).toLocaleString() : "-"}</td>
                            <td>
                              <div className="action-cell">
                                <button type="button" className="ghost-btn" onClick={() => openTaskDetail(task)}>
                                  详情
                                </button>
                                {task.status === "running" ? (
                                  <button
                                    type="button"
                                    className="ghost-btn"
                                    onClick={() => handleCancelPullTask(task.taskId)}
                                  >
                                    取消
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted">暂无远程批量任务</p>
                )}
              </div>
              <div className="stats-card" style={{ marginTop: 12 }}>
                <h3>磁盘扫描任务</h3>
                {(tasksCenter?.diskScanTasks || []).length ? (
                  <div className="table-wrap">
                    <table className="repo-table">
                      <thead>
                        <tr>
                          <th>根目录</th>
                          <th>状态</th>
                          <th>发现</th>
                          <th>开始</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tasksCenter.diskScanTasks.map((task) => (
                          <tr key={task.taskId}>
                            <td className="truncate-cell" title={task.rootPath}>
                              {task.rootPath || "-"}
                            </td>
                            <td>{task.status}</td>
                            <td>{task.foundCount ?? 0}</td>
                            <td>{task.startedAt ? new Date(task.startedAt).toLocaleString() : "-"}</td>
                            <td>
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={async () => {
                                  try {
                                    const detail = await request(`/api/repositories/disk-scan/${task.taskId}`);
                                    setDiskScanTask(detail);
                                    navigateTo("disk-scan");
                                  } catch (error) {
                                    notify(error.message, "error");
                                  }
                                }}
                              >
                                查看
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted">暂无磁盘扫描任务</p>
                )}
              </div>
            </section>
          ) : null}

          {view === "tags" ? (
            <section className="panel">
              <h2>标签分组</h2>
              <p className="muted">在仓库列表勾选后可批量打标；也可在此查看标签分布。</p>
              <div className="form form-grid-3" style={{ marginBottom: 12 }}>
                <input
                  value={tagBatchForm.tags}
                  onChange={(e) => setTagBatchForm((prev) => ({ ...prev, tags: e.target.value }))}
                  placeholder="标签，逗号分隔"
                  className="field-span-2"
                />
                <select
                  value={tagBatchForm.mode}
                  onChange={(e) => setTagBatchForm((prev) => ({ ...prev, mode: e.target.value }))}
                >
                  <option value="add">追加</option>
                  <option value="set">覆盖</option>
                  <option value="remove">移除</option>
                </select>
                <button type="button" onClick={handleBatchTags} disabled={isBusy("batchTags")}>
                  对已选 {selectedIds.length} 个仓库执行
                </button>
              </div>
              <div className="stats-list">
                {tagsList.map((tag) => (
                  <div key={tag.name} className="stats-item">
                    <span>{tag.name}</span>
                    <span>{tag.count}</span>
                  </div>
                ))}
                {!tagsList.length ? <p className="muted">暂无标签</p> : null}
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="repo-table">
                  <thead>
                    <tr>
                      <th style={{ width: 56 }}>选择</th>
                      <th>仓库</th>
                      <th>标签</th>
                      <th>路径</th>
                    </tr>
                  </thead>
                  <tbody>
                    {repositories.map((repo) => (
                      <tr key={repo.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(repo.id)}
                            onChange={() => toggleSelect(repo.id)}
                          />
                        </td>
                        <td>{repo.name}</td>
                        <td>{(repo.tags || []).join(", ") || "-"}</td>
                        <td className="truncate-cell" title={repo.localPath}>
                          {repo.localPath}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {view === "audit" ? (
            <section className="panel">
              <h2>审计日志</h2>
              <button type="button" className="ghost-btn" onClick={loadAuditLogs} style={{ marginBottom: 10 }}>
                刷新
              </button>
              <div className="table-wrap">
                <table className="repo-table">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>类型</th>
                      <th>状态</th>
                      <th>仓库</th>
                      <th>目标</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.operationId || `${log.startedAt}-${log.type}`}>
                        <td>{log.startedAt ? new Date(log.startedAt).toLocaleString() : "-"}</td>
                        <td>{log.type}</td>
                        <td className={log.status === "success" ? "risk-low" : log.status === "failed" ? "risk-high" : ""}>
                          {log.status}
                        </td>
                        <td>{log.repoName || log.repoId || "-"}</td>
                        <td className="truncate-cell" title={log.target || ""}>
                          {log.target || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!auditLogs.length ? <p className="muted">暂无审计日志</p> : null}
              </div>
            </section>
          ) : null}

          {view === "credentials" ? (
            <section className="panel">
              <h2>凭证与环境</h2>
              {(credentials?.tips || []).map((tip) => (
                <p key={tip} className="muted">
                  · {tip}
                </p>
              ))}
              <div className="schedule-grid" style={{ marginTop: 12 }}>
                <label className="field-block">
                  <span>HTTP 代理</span>
                  <input
                    value={settingsForm.httpProxy}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, httpProxy: e.target.value }))}
                    placeholder="例如 http://127.0.0.1:7890"
                  />
                </label>
                <label className="field-block">
                  <span>HTTPS 代理</span>
                  <input
                    value={settingsForm.httpsProxy}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, httpsProxy: e.target.value }))}
                    placeholder="例如 http://127.0.0.1:7890"
                  />
                </label>
              </div>
              <div className="schedule-action-row">
                <button
                  type="button"
                  onClick={() =>
                    handleSaveSettings({
                      httpProxy: settingsForm.httpProxy,
                      httpsProxy: settingsForm.httpsProxy,
                    })
                  }
                  disabled={isBusy("saveSettings")}
                >
                  保存代理设置
                </button>
              </div>
              <p className="muted" style={{ marginTop: 8 }}>
                访问令牌已配置：{credentials?.accessTokenEnabled ? "是" : "否"}（可在「设置」中修改）
              </p>
            </section>
          ) : null}

          {view === "settings" ? (
            <section className="panel">
              <h2>系统设置</h2>
              <div className="schedule-grid">
                <label className="field-block">
                  <span>更新策略</span>
                  <select
                    value={settingsForm.updateStrategy}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, updateStrategy: e.target.value }))}
                  >
                    <option value="ff-only">ff-only</option>
                    <option value="rebase">rebase</option>
                    <option value="merge">merge</option>
                  </select>
                </label>
                <label className="field-block">
                  <span>最大并发 workers</span>
                  <input
                    type="number"
                    min="1"
                    max="16"
                    value={settingsForm.maxWorkers}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, maxWorkers: Number(e.target.value || 1) }))
                    }
                  />
                </label>
                <label className="field-block">
                  <span>默认扫描深度</span>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    value={settingsForm.defaultScanDepth}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        defaultScanDepth: Number(e.target.value || 6),
                      }))
                    }
                  />
                </label>
                <label className="field-block">
                  <span>访问令牌 Access Token</span>
                  <input
                    type="password"
                    value={settingsForm.accessToken}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, accessToken: e.target.value }))}
                    placeholder="写入 localStorage 与后端设置"
                  />
                </label>
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowStash}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, allowStash: e.target.checked }))}
                  />
                  允许 stash（allowStash）
                </label>
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={settingsForm.skipIfDirty}
                    onChange={(e) => setSettingsForm((prev) => ({ ...prev, skipIfDirty: e.target.checked }))}
                  />
                  脏工作区跳过（skipIfDirty）
                </label>
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={settingsForm.notifyOnTaskDone}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, notifyOnTaskDone: e.target.checked }))
                    }
                  />
                  任务完成通知（notifyOnTaskDone）
                </label>
              </div>
              <div className="schedule-action-row">
                <button type="button" onClick={() => handleSaveSettings()} disabled={isBusy("saveSettings")}>
                  保存设置
                </button>
              </div>
              <div style={{ marginTop: 12 }}>
                <h3>最近路径</h3>
                <PathChips paths={settingsForm.recentPaths} onPick={() => {}} label="recentPaths" />
                {!settingsForm.recentPaths?.length ? <p className="muted">暂无 recentPaths</p> : null}
              </div>
            </section>
          ) : null}

          {view === "about" ? (
            <section className="panel">
              <h2>关于 / 备份</h2>
              <p>
                <strong>HuazeGitManager</strong> 版本 <strong>1.0</strong>
              </p>
              <p className="muted">
                当前正式后端为 Django（端口 8050）。仓库内 Node server 为遗留实现，默认未使用。
              </p>
              <button type="button" onClick={handleBackup} disabled={isBusy("backup")}>
                {isBusy("backup") ? "备份中..." : "备份数据库"}
              </button>
            </section>
          ) : null}
        </main>
      </div>

      {detailRepo ? (
        <div className="modal-mask" onClick={closeDetail}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>{detailRepo.name}</h3>
              <button type="button" onClick={closeDetail}>
                关闭
              </button>
            </div>
            <div className="tab-row">
              {DETAIL_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={activeTab === tab.key ? "tab active" : "tab"}
                  onClick={() => switchDetailTab(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="tab-panel">
              {activeTab === "overview" ? (
                <div>
                  <p>路径：{detailRepo.localPath}</p>
                  <div className="copy-line">
                    <span>远程原始地址：{detailRepo.remoteUrl || "无"}</span>
                    {detailRepo.remoteUrl ? (
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => copyText(detailRepo.remoteUrl)}
                      >
                        复制
                      </button>
                    ) : null}
                  </div>
                  <p>
                    Git 状态：
                    <StatusBadge gitStatus={detailRepo.gitStatus} />
                  </p>
                  <p>标签：{(detailRepo.tags || []).join(", ") || "无"}</p>
                  <p>语言：{detailRepo.language || "未知"}</p>
                  <p>框架：{detailRepo.projectInfo?.framework || "未知"}</p>
                  <p>许可证风险：{detailRepo.licenseInfo?.riskLevel || "unknown"}</p>
                  <p>项目类型：{detailRepo.projectInfo?.projectType || "未知"}</p>
                  <p>活跃度：{detailRepo.activityInfo?.commitFrequency || "未知"}</p>
                  <p>简介：{detailRepo.readmeSummary || "暂无"}</p>
                </div>
              ) : null}

              {activeTab === "branches" ? (
                <div>
                  <p className="muted">
                    当前分支：{detailRepo.gitInfo?.currentBranch || detailRepo.gitStatus?.currentBranch || "unknown"}
                  </p>
                  <ul className="detail-list">
                    {(detailData.branches || []).map((branch) => (
                      <li key={branch} className="copy-line">
                        <span>{branch}</span>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => handleCheckoutBranch(branch)}
                          disabled={isBusy(`checkout:${detailRepo.id}`)}
                        >
                          切换
                        </button>
                      </li>
                    ))}
                    {!detailData.branches?.length ? <li className="muted">暂无分支数据</li> : null}
                  </ul>
                </div>
              ) : null}

              {activeTab === "status" ? (
                <div>
                  <pre className="code-block">
                    {detailData.statusSummary
                      ? JSON.stringify(detailData.statusSummary, null, 2)
                      : "暂无工作区摘要"}
                  </pre>
                </div>
              ) : null}

              {activeTab === "gitignore" ? (
                <pre className="code-block">{detailData.gitignore?.content || "未找到 .gitignore"}</pre>
              ) : null}

              {activeTab === "license" ? (
                <div>
                  <p>协议：{detailData.license?.licenseInfo?.licenseType || "未知"}</p>
                  <p>风险：{detailData.license?.licenseInfo?.riskLevel || "unknown"}</p>
                  <p>{detailData.license?.licenseInfo?.riskNote || "暂无说明"}</p>
                  <pre className="code-block">
                    {detailData.license?.licenseText || detailData.license?.licenseInfo?.licenseText || "暂无 LICENSE 原文"}
                  </pre>
                </div>
              ) : null}

              {activeTab === "logs" ? (
                <ul className="detail-list">
                  {(detailData.logs || []).map((log) => (
                    <li key={log.operationId}>
                      <strong>
                        [{log.status}] {log.type}
                      </strong>
                      <p className="muted">
                        开始：{new Date(log.startedAt).toLocaleString()}，结束：
                        {new Date(log.endedAt).toLocaleString()}
                      </p>
                      {(log.steps || []).map((step, idx) => (
                        <p key={`${log.operationId}-${idx}`} className={step.level === "error" ? "risk-high" : "muted"}>
                          {new Date(step.at).toLocaleTimeString()} - {step.message}
                          {step.detail ? ` ${JSON.stringify(step.detail)}` : ""}
                        </p>
                      ))}
                    </li>
                  ))}
                  {!detailData.logs?.length ? <li className="muted">暂无操作日志</li> : null}
                </ul>
              ) : null}

              {activeTab === "tech" ? (
                <div>
                  <p>项目类型：{detailRepo.projectInfo?.projectType || "未知"}</p>
                  <p>框架：{detailRepo.projectInfo?.framework || "未知"}</p>
                  <p>入口文件：{detailRepo.projectInfo?.entryFile || "未知"}</p>
                  <p>
                    Docker：{detailRepo.projectInfo?.hasDockerfile ? "是" : "否"} | CI：
                    {detailRepo.projectInfo?.hasCI ? "是" : "否"}
                  </p>
                  <div className="deps">
                    {(detailRepo.projectInfo?.mainDeps || []).map((dep) => (
                      <span key={dep} className="dep-pill">
                        {dep}
                      </span>
                    ))}
                    {!detailRepo.projectInfo?.mainDeps?.length ? <span className="muted">暂无依赖信息</span> : null}
                  </div>
                </div>
              ) : null}

              {activeTab === "remotes" ? (
                <div>
                  {(detailRepo.gitStatus?.remotes || []).length ? (
                    <ul className="detail-list">
                      {detailRepo.gitStatus.remotes.map((remote) => (
                        <li key={remote.name || remote.fetchUrl}>
                          <strong>{remote.name || "remote"}</strong>
                          <p className="muted">fetch：{remote.fetchUrl || "-"}</p>
                          <p className="muted">push：{remote.pushUrl || "-"}</p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {detailRepo.githubMeta ? (
                    <>
                      <h4>GitHub 元数据</h4>
                      <p>
                        仓库：{detailRepo.githubMeta.owner}/{detailRepo.githubMeta.repo}
                      </p>
                      <p>Stars：{detailRepo.githubMeta.stars || 0}</p>
                      <p>Forks：{detailRepo.githubMeta.forks || 0}</p>
                      <p>Issues：{detailRepo.githubMeta.openIssues || 0}</p>
                      <p>主页：{detailRepo.githubMeta.homepage || "无"}</p>
                    </>
                  ) : null}
                  {!detailRepo.gitStatus?.remotes?.length && !detailRepo.githubMeta ? (
                    <p className="muted">暂无远程信息（可先刷新 Git 状态）</p>
                  ) : null}
                </div>
              ) : null}

              {activeTab === "commits" ? (
                <ul className="detail-list">
                  {detailData.commits.map((commit) => (
                    <li key={commit.hash}>
                      <strong>{commit.message}</strong>
                      <p className="muted">
                        {commit.author_name} · {commit.date}
                      </p>
                    </li>
                  ))}
                  {!detailData.commits.length ? <li>暂无提交记录</li> : null}
                </ul>
              ) : null}

              {activeTab === "readme" ? (
                <pre className="code-block">{detailData.readme?.content || "未找到 README"}</pre>
              ) : null}

              {activeTab === "tree" ? <div>{renderTree(detailData.tree)}</div> : null}
            </div>
          </div>
        </div>
      ) : null}

      {scheduleModal.open ? (
        <div className="modal-mask" onClick={closeScheduleModal}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>定时设置 - {scheduleModal.repo?.name}</h3>
              <button type="button" onClick={closeScheduleModal}>
                关闭
              </button>
            </div>
            <div className="tab-panel">
              <div className="schedule-config">
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={scheduleModal.enabled}
                    onChange={(event) =>
                      setScheduleModal((prev) => ({ ...prev, enabled: event.target.checked }))
                    }
                  />
                  启用该仓库定时更新
                </label>

                <div className="schedule-hint">
                  <span className="schedule-hint-icon">{getScheduleModeInfo(scheduleModal.mode).icon}</span>
                  <span>{getScheduleModeInfo(scheduleModal.mode).label}</span>
                </div>

                <div className="schedule-grid">
                  <label className="field-block">
                    <span>更新策略</span>
                    <select
                      value={scheduleModal.mode}
                      onChange={(event) =>
                        setScheduleModal((prev) => ({ ...prev, mode: event.target.value }))
                      }
                      disabled={!scheduleModal.enabled}
                    >
                      <option value="interval">每隔多少分钟</option>
                      <option value="daily">每天固定时间</option>
                      <option value="weekly">每周固定时间</option>
                      <option value="monthly">每月固定时间</option>
                      <option value="every_days">每多少天</option>
                      <option value="once">指定时间（一次）</option>
                    </select>
                  </label>

                  {scheduleModal.mode === "interval" ? (
                    <label className="field-block">
                      <span>更新间隔（分钟）</span>
                      <input
                        className="interval-input"
                        type="number"
                        min="1"
                        value={scheduleModal.intervalMinutes}
                        onChange={(event) =>
                          setScheduleModal((prev) => ({
                            ...prev,
                            intervalMinutes: Number(event.target.value || 1),
                          }))
                        }
                        disabled={!scheduleModal.enabled}
                      />
                    </label>
                  ) : null}

                  {["daily", "weekly", "monthly", "every_days"].includes(scheduleModal.mode) ? (
                    <label className="field-block">
                      <span>执行时间</span>
                      <input
                        type="time"
                        value={scheduleModal.timeOfDay}
                        onChange={(event) =>
                          setScheduleModal((prev) => ({ ...prev, timeOfDay: event.target.value }))
                        }
                        disabled={!scheduleModal.enabled}
                      />
                    </label>
                  ) : null}

                  {scheduleModal.mode === "weekly" ? (
                    <label className="field-block">
                      <span>星期</span>
                      <select
                        value={scheduleModal.weekday}
                        onChange={(event) =>
                          setScheduleModal((prev) => ({ ...prev, weekday: Number(event.target.value) }))
                        }
                        disabled={!scheduleModal.enabled}
                      >
                        <option value={0}>周一</option>
                        <option value={1}>周二</option>
                        <option value={2}>周三</option>
                        <option value={3}>周四</option>
                        <option value={4}>周五</option>
                        <option value={5}>周六</option>
                        <option value={6}>周日</option>
                      </select>
                    </label>
                  ) : null}

                  {scheduleModal.mode === "monthly" ? (
                    <label className="field-block">
                      <span>每月第几天</span>
                      <input
                        className="interval-input"
                        type="number"
                        min="1"
                        max="31"
                        value={scheduleModal.dayOfMonth}
                        onChange={(event) =>
                          setScheduleModal((prev) => ({
                            ...prev,
                            dayOfMonth: Number(event.target.value || 1),
                          }))
                        }
                        disabled={!scheduleModal.enabled}
                      />
                    </label>
                  ) : null}

                  {scheduleModal.mode === "every_days" ? (
                    <>
                      <label className="field-block">
                        <span>每多少天</span>
                        <input
                          className="interval-input"
                          type="number"
                          min="1"
                          value={scheduleModal.everyDays}
                          onChange={(event) =>
                            setScheduleModal((prev) => ({
                              ...prev,
                              everyDays: Number(event.target.value || 1),
                            }))
                          }
                          disabled={!scheduleModal.enabled}
                        />
                      </label>
                      <label className="field-block">
                        <span>起始日期</span>
                        <input
                          type="date"
                          value={scheduleModal.startDate}
                          onChange={(event) =>
                            setScheduleModal((prev) => ({ ...prev, startDate: event.target.value }))
                          }
                          disabled={!scheduleModal.enabled}
                        />
                      </label>
                    </>
                  ) : null}

                  {scheduleModal.mode === "once" ? (
                    <label className="field-block field-span-2">
                      <span>指定时间</span>
                      <input
                        type="datetime-local"
                        value={scheduleModal.onceAt}
                        onChange={(event) =>
                          setScheduleModal((prev) => ({ ...prev, onceAt: event.target.value }))
                        }
                        disabled={!scheduleModal.enabled}
                      />
                    </label>
                  ) : null}
                </div>
              </div>

              <div className="schedule-action-row">
                <button
                  type="button"
                  onClick={handleConfigSchedule}
                  disabled={isBusy(`scheduleSave:${scheduleModal.repo?.id || "none"}`)}
                >
                  保存
                </button>
                <button type="button" className="ghost-btn" onClick={closeScheduleModal}>
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {taskDetailModal.open ? (
        <div className="modal-mask" onClick={closeTaskDetail}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>拉取任务详情</h3>
              <button type="button" onClick={closeTaskDetail}>
                关闭
              </button>
            </div>
            <div className="tab-panel">
              <p>目标路径：{taskDetailModal.task?.targetPath || "未指定"}</p>
              <p className="muted">
                开始：{taskDetailModal.task?.startedAt ? new Date(taskDetailModal.task.startedAt).toLocaleString() : "暂无"}，结束：
                {taskDetailModal.task?.endedAt ? new Date(taskDetailModal.task.endedAt).toLocaleString() : "进行中"}
              </p>
              <ul className="batch-task-sublist">
                {(taskDetailModal.task?.items || []).map((item) => (
                  <li key={`${taskDetailModal.task.taskId}-${item.index}`}>
                    <div>
                      <p className="batch-item-url" title={item.remoteUrl}>{item.remoteUrl}</p>
                      <p className="muted">
                        开始：{item.startedAt ? new Date(item.startedAt).toLocaleString() : "暂无"}，结束：
                        {item.endedAt ? new Date(item.endedAt).toLocaleString() : "进行中"}
                      </p>
                      {item.message ? <p className={item.status === "failed" ? "risk-high" : "muted"}>{item.message}</p> : null}
                    </div>
                    <span className={item.status === "failed" ? "risk-high" : item.status === "success" ? "risk-low" : "muted"}>
                      {item.status === "pending" ? "等待中" : item.status === "running" ? "进行中" : item.status === "success" ? "成功" : item.status === "cancelled" ? "已取消" : "失败"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {taskEditModal.open ? (
        <div className="modal-mask" onClick={closeTaskEdit}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>编辑任务配置</h3>
              <button type="button" onClick={closeTaskEdit}>
                关闭
              </button>
            </div>
            <div className="tab-panel">
              {(() => {
                const currentTask = pullTasks.find((task) => task.taskId === taskEditModal.taskId);
                if (!currentTask) return null;
                return (
                  <p className="muted">
                    任务统计：总数 {currentTask.total || 0}，成功 {currentTask.successCount || 0}，失败 {currentTask.failCount || 0}，
                    进度 {currentTask.progress || 0}%
                  </p>
                );
              })()}
              <label className="field-block">
                <span>目标路径</span>
                <div className="batch-path-row">
                  <input
                    value={taskEditModal.targetPath}
                    onChange={(event) =>
                      setTaskEditModal((prev) => ({ ...prev, targetPath: event.target.value }))
                    }
                    placeholder="任务目标路径（可选）"
                  />
                  <button
                    type="button"
                    onClick={handlePickTaskEditFolder}
                    disabled={folderDialogBusy || isBusy("pickTaskEditFolder")}
                  >
                    选择文件夹
                  </button>
                </div>
              </label>
              <label className="field-block">
                <span>模式</span>
                <select
                  value={taskEditModal.mode}
                  onChange={(event) =>
                    setTaskEditModal((prev) => ({ ...prev, mode: event.target.value }))
                  }
                >
                  <option value="sync">自动同步（存在则更新，不存在则克隆）</option>
                  <option value="update-only">仅更新（仓库必须已存在）</option>
                  <option value="clone-only">仅克隆（仓库必须不存在）</option>
                </select>
              </label>
              <label className="field-block">
                <span>备注</span>
                <input
                  value={taskEditModal.description}
                  onChange={(event) =>
                    setTaskEditModal((prev) => ({ ...prev, description: event.target.value }))
                  }
                  placeholder="任务备注（可选）"
                />
              </label>
              <div className="schedule-action-row">
                <button type="button" onClick={handleSaveTaskEdit}>
                  保存
                </button>
                <button type="button" className="ghost-btn" onClick={closeTaskEdit}>
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
