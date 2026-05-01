import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const DETAIL_TABS = [
  { key: "overview", label: "概览" },
  { key: "logs", label: "操作日志" },
  { key: "license", label: "许可证" },
  { key: "tech", label: "技术栈" },
  { key: "github", label: "GitHub" },
  { key: "commits", label: "Commits" },
  { key: "readme", label: "README" },
  { key: "tree", label: "文件树" },
];

function App() {
  const [view, setView] = useState("repos");
  const [repositories, setRepositories] = useState([]);
  const [stats, setStats] = useState(null);
  const [formData, setFormData] = useState({
    localPath: "",
    description: "",
  });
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
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyMap, setBusyMap] = useState({});
  const [folderDialogBusy, setFolderDialogBusy] = useState(false);
  const folderDialogLockRef = useRef(false);
  const taskPollTimersRef = useRef({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [sortConfig, setSortConfig] = useState({ key: "index", order: "asc" });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [columns, setColumns] = useState([
    { key: "index", label: "序号", width: 70, sortable: true },
    { key: "select", label: "选择", width: 70, sortable: false },
    { key: "name", label: "仓库名", width: 180, sortable: true },
    { key: "diskSize", label: "磁盘占用", width: 120, sortable: true },
    { key: "description", label: "备注", width: 180, sortable: true },
    { key: "license", label: "协议", width: 130, sortable: true },
    { key: "branch", label: "分支", width: 120, sortable: true },
    { key: "language", label: "语言", width: 110, sortable: true },
    { key: "updateResult", label: "更新结果", width: 180, sortable: true },
    { key: "updateTime", label: "更新时间", width: 180, sortable: true },
    { key: "schedule", label: "定时更新", width: 180, sortable: false },
    { key: "path", label: "路径", width: 260, sortable: true },
    { key: "actions", label: "操作", width: 280, sortable: false },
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
  });

  async function request(url, options = {}) {
    const { timeoutMs = 8000, ...fetchOptions } = options;
    let response;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        ...fetchOptions,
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
      setMessage(error.message);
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
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadScheduler() {
    try {
      const data = await request("/api/scheduler");
      setScheduler(data);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!formData.localPath.trim()) {
      setMessage("请填写本地仓库路径");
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
      setMessage("仓库添加成功");
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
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
      setMessage("定时更新配置已保存");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function runSchedulerNow() {
    try {
      setLoading(true);
      const summary = await request("/api/scheduler/run", { method: "POST" });
      setMessage(
        `已执行一次拉取更新：成功 ${summary?.successCount || 0}，失败 ${summary?.failCount || 0}`,
      );
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      setMessage(error.message);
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
      setMessage("暂无仓库可刷新");
      return;
    }
    const ids = repositories.map((repo) => repo.id).filter(Boolean);
    if (!ids.length) {
      setMessage("未找到可刷新的仓库");
      return;
    }
    try {
      await runWithBusy("refreshAllStatus", () =>
        request("/api/repositories/batch/scan", {
          method: "POST",
          body: JSON.stringify({ ids }),
          timeoutMs: 180000,
        }),
      );
      setMessage(`状态已刷新，共 ${ids.length} 个仓库`);
      await loadRepositories();
      await loadScheduler();
    } catch (error) {
      setMessage(error.message);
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

  async function handleRemoveRepository(id) {
    const confirmed = window.confirm("确认仅从列表移除该仓库？不会删除磁盘文件。");
    if (!confirmed) return;
    try {
      await runWithBusy(`remove:${id}`, () => request(`/api/repositories/${id}`, { method: "DELETE" }));
      setMessage("仓库已从列表移除");
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleDeleteRepository(id) {
    const confirmed = window.confirm("确认删除该仓库？将删除列表记录和磁盘中的仓库文件，且不可恢复。");
    if (!confirmed) return;
    try {
      await runWithBusy(`delete:${id}`, () => request(`/api/repositories/${id}/destroy`, { method: "DELETE" }));
      setMessage("仓库已删除（含磁盘文件）");
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
    }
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
      setMessage(`正在更新：${repo.name}`);
      await runWithBusy(`scheduleRun:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/schedule/run`, {
          method: "POST",
          timeoutMs: 120000,
        }),
      );
      setMessage("已执行该仓库更新");
      await loadRepositories();
    } catch (error) {
      setMessage(error.message);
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
    } catch (error) {
      setMessage(error.message);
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
      (tab === "tree" && !detailData.tree.length)
    ) {
      await loadDetail(detailRepo, tab);
    }
  }

  function closeDetail() {
    setDetailRepo(null);
    setActiveTab("overview");
    setDetailData({ logs: [], license: null, commits: [], readme: null, tree: [] });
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      Object.values(taskPollTimersRef.current).forEach((timer) => clearInterval(timer));
      taskPollTimersRef.current = {};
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
  const sortedRepositories = useMemo(() => {
    const list = [...repositories];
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
  }, [repositories, sortConfig]);
  const totalPages = Math.max(Math.ceil(sortedRepositories.length / pageSize), 1);
  const pagedRepositories = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRepositories.slice(start, start + pageSize);
  }, [sortedRepositories, currentPage, pageSize]);
  return (
    <div className="page">
      <header className="header">
        <h1>Git 仓库本地管理系统</h1>
        <p>{repositoryCountText}</p>
        <div className="view-switch">
          <button type="button" className={view === "repos" ? "tab active" : "tab"} onClick={() => setView("repos")}>
            仓库
          </button>
          <button
            type="button"
            className={view === "stats" ? "tab active" : "tab"}
            onClick={async () => {
              setView("stats");
              await loadStats();
            }}
          >
            统计
          </button>
        </div>
      </header>

      {view === "repos" ? (
        <>
          <section className="panel">
        <h2>添加仓库</h2>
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
                  开启定时拉取更新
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
          </section>

          <section className="panel">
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
              onClick={handleRefreshAllStatus}
              disabled={isBusy("refreshAllStatus") || !repositories.length}
            >
              {isBusy("refreshAllStatus") ? "刷新中..." : "刷新状态"}
            </button>
            <select value={languageFilter} onChange={(e) => setLanguageFilter(e.target.value)}>
              <option value="">全部语言</option>
              <option value="JavaScript">JavaScript</option>
              <option value="TypeScript">TypeScript</option>
              <option value="Python">Python</option>
              <option value="Go">Go</option>
              <option value="Java">Java</option>
            </select>
            <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
              <option value="">全部风险</option>
              <option value="low">低风险</option>
              <option value="medium">中风险</option>
              <option value="high">高风险</option>
            </select>
            <button type="button" onClick={handleBatchScan} disabled={isBusy("batchScan") || !selectedIds.length}>
              批量扫描
            </button>
            <button type="button" onClick={handleBatchPull} disabled={isBusy("batchPull") || !selectedIds.length}>
              批量 Pull
            </button>
          </div>
        </div>
        {message ? <p className="message">{message}</p> : null}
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
                  <td>{repo.name}</td>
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
                      <button type="button" onClick={() => handleRescan(repo.id)} disabled={isBusy(`rescan:${repo.id}`)}>
                        刷新
                      </button>
                      <button type="button" onClick={() => handleRemoveRepository(repo.id)} disabled={isBusy(`remove:${repo.id}`)}>
                        移除
                      </button>
                      <button type="button" onClick={() => handleDeleteRepository(repo.id)} disabled={isBusy(`delete:${repo.id}`)}>
                        删除
                      </button>
                      <button type="button" onClick={() => openScheduleModal(repo)}>
                        定时设置
                      </button>
                      <button type="button" onClick={() => handleRunSingleSchedule(repo)} disabled={isBusy(`scheduleRun:${repo.id}`)}>
                        立即更新
                      </button>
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

        </>
      ) : (
        <section className="panel">
          <h2>统计面板</h2>
          {stats ? (
            <>
              <div className="stats-overview">
                <div className="stats-kpi">
                  <span>仓库总数</span>
                  <strong>{stats.totalCount}</strong>
                </div>
                <div className="stats-kpi">
                  <span>总大小 (MB)</span>
                  <strong>{stats.totalSizeMB}</strong>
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
            <p className="muted">点击统计后加载数据</p>
          )}
        </section>
      )}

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
                  <p>语言：{detailRepo.language || "未知"}</p>
                  <p>框架：{detailRepo.projectInfo?.framework || "未知"}</p>
                  <p>许可证风险：{detailRepo.licenseInfo?.riskLevel || "unknown"}</p>
                  <p>项目类型：{detailRepo.projectInfo?.projectType || "未知"}</p>
                  <p>活跃度：{detailRepo.activityInfo?.commitFrequency || "未知"}</p>
                  <p>简介：{detailRepo.readmeSummary || "暂无"}</p>
                </div>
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

              {activeTab === "github" ? (
                <div>
                  {detailRepo.githubMeta ? (
                    <>
                      <p>
                        仓库：{detailRepo.githubMeta.owner}/{detailRepo.githubMeta.repo}
                      </p>
                      <p>Stars：{detailRepo.githubMeta.stars || 0}</p>
                      <p>Forks：{detailRepo.githubMeta.forks || 0}</p>
                      <p>Issues：{detailRepo.githubMeta.openIssues || 0}</p>
                      <p>主页：{detailRepo.githubMeta.homepage || "无"}</p>
                    </>
                  ) : (
                    <p className="muted">暂无 GitHub 元数据</p>
                  )}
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
