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
  const [scheduler, setScheduler] = useState({
    autoPullEnabled: false,
    intervalMinutes: 60,
    lastRunAt: null,
    lastRunSummary: null,
    runHistory: [],
  });
  const [keyword, setKeyword] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [riskFilter, setRiskFilter] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyMap, setBusyMap] = useState({});
  const [folderDialogBusy, setFolderDialogBusy] = useState(false);
  const folderDialogLockRef = useRef(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [expandedHistoryKeys, setExpandedHistoryKeys] = useState([]);
  const [failOnlyHistoryKeys, setFailOnlyHistoryKeys] = useState([]);
  const [historySectionOpen, setHistorySectionOpen] = useState(false);
  const [historyKeyword, setHistoryKeyword] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(5);
  const [sortConfig, setSortConfig] = useState({ key: "index", order: "asc" });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [columns, setColumns] = useState([
    { key: "index", label: "序号", width: 70, sortable: true },
    { key: "select", label: "选择", width: 70, sortable: false },
    { key: "name", label: "仓库名", width: 180, sortable: true },
    { key: "summary", label: "项目简介", width: 260, sortable: true },
    { key: "techStack", label: "技术栈摘要", width: 240, sortable: true },
    { key: "description", label: "备注", width: 180, sortable: true },
    { key: "license", label: "协议", width: 130, sortable: true },
    { key: "risk", label: "风险", width: 90, sortable: true },
    { key: "branch", label: "分支", width: 120, sortable: true },
    { key: "language", label: "语言", width: 110, sortable: true },
    { key: "framework", label: "框架", width: 110, sortable: true },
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
    intervalMinutes: 60,
  });
  const [detailData, setDetailData] = useState({
    logs: [],
    license: null,
    commits: [],
    readme: null,
    tree: [],
  });

  async function request(url, options = {}) {
    let response;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        ...options,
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
      const data = await runWithBusy("pickLocalFolder", () => request("/api/system/select-folder"));
      setFormData((prev) => ({ ...prev, localPath: data.path }));
      setMessage("已选择文件夹");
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

  async function handlePickFolder() {
    if (folderDialogLockRef.current) return;
    folderDialogLockRef.current = true;
    setFolderDialogBusy(true);
    setMessage("正在打开系统目录选择窗口...");
    try {
      const data = await runWithBusy("pickRemoteFolder", () => request("/api/system/select-folder"));
      setRemoteForm((prev) => ({ ...prev, targetPath: data.path }));
      setMessage("已选择文件夹");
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

  async function handleDeleteHistoryRecord(startedAt) {
    if (!startedAt) return;
    const confirmed = window.confirm("确认删除这条更新历史记录？");
    if (!confirmed) return;
    try {
      await runWithBusy(`historyDelete:${startedAt}`, () =>
        request(`/api/scheduler/history/${encodeURIComponent(startedAt)}`, { method: "DELETE" }),
      );
      setMessage("历史记录已删除");
      await loadScheduler();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleClearHistory() {
    const confirmed = window.confirm("确认清空全部更新历史记录？该操作不可恢复。");
    if (!confirmed) return;
    try {
      await runWithBusy("historyClear", () => request("/api/scheduler/history", { method: "DELETE" }));
      setExpandedHistoryKeys([]);
      setFailOnlyHistoryKeys([]);
      setHistoryPage(1);
      setMessage("更新历史已清空");
      await loadScheduler();
    } catch (error) {
      setMessage(error.message);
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

  async function copyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Git 地址已复制");
    } catch (error) {
      setMessage("复制失败，请手动复制");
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
    if (!repo.remoteUrl) {
      setMessage("该仓库没有远程地址，无法配置定时更新");
      return;
    }
    setScheduleModal({
      open: true,
      repo,
      enabled: Boolean(repo.schedule?.enabled),
      intervalMinutes: Number(repo.schedule?.intervalMinutes || 60),
    });
  }

  function closeScheduleModal() {
    setScheduleModal({ open: false, repo: null, enabled: false, intervalMinutes: 60 });
  }

  async function handleConfigSchedule() {
    const repo = scheduleModal.repo;
    if (!repo) return;
    const enabled = Boolean(scheduleModal.enabled);
    const intervalMinutes = Math.max(Number(scheduleModal.intervalMinutes || 60), 1);
    try {
      await runWithBusy(`scheduleSave:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/schedule`, {
          method: "POST",
          body: JSON.stringify({ enabled, intervalMinutes }),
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
    if (!repo.remoteUrl) {
      setMessage("该仓库没有远程地址，无法配置定时更新");
      return;
    }
    try {
      await runWithBusy(`scheduleRun:${repo.id}`, () =>
        request(`/api/repositories/${repo.id}/schedule/run`, { method: "POST" }),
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
    if (key === "description") return repo.description || "";
    if (key === "summary") return repo.readmeSummary || "";
    if (key === "techStack") {
      return `${repo.projectInfo?.projectType || ""} ${repo.projectInfo?.framework || ""}`.trim();
    }
    if (key === "license") return repo.licenseInfo?.licenseType || "";
    if (key === "risk") return repo.licenseInfo?.riskLevel || "";
    if (key === "branch") return repo.gitInfo?.currentBranch || "";
    if (key === "language") return repo.language || "";
    if (key === "framework") return repo.projectInfo?.framework || "";
    if (key === "path") return repo.localPath || "";
    return "";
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

  function toggleHistoryExpand(key) {
    setExpandedHistoryKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  function toggleHistoryFailOnly(key) {
    setFailOnlyHistoryKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const repositoryCountText = useMemo(() => `共 ${repositories.length} 个仓库`, [repositories]);
  const sortedRepositories = useMemo(() => {
    const list = [...repositories];
    if (!sortConfig?.key || sortConfig.key === "index") return list;
    list.sort((a, b) => {
      const av = String(getSortValue(a, sortConfig.key)).toLowerCase();
      const bv = String(getSortValue(b, sortConfig.key)).toLowerCase();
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
  const filteredHistory = useMemo(() => {
    const list = scheduler.runHistory || [];
    const keyword = historyKeyword.trim().toLowerCase();
    if (!keyword) return list;
    return list.filter((record) => {
      const base = `${record.startedAt || ""} ${record.status || ""}`.toLowerCase();
      const inBase = base.includes(keyword);
      const inResults = (record.results || []).some((item) =>
        `${item.name || ""} ${item.message || ""}`.toLowerCase().includes(keyword),
      );
      return inBase || inResults;
    });
  }, [scheduler.runHistory, historyKeyword]);
  const historyTotalPages = Math.max(Math.ceil(filteredHistory.length / historyPageSize), 1);
  const pagedHistory = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return filteredHistory.slice(start, start + historyPageSize);
  }, [filteredHistory, historyPage, historyPageSize]);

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
        <form onSubmit={handleSubmit} className="form">
          <input
            value={formData.localPath}
            onChange={(event) =>
              setFormData((prev) => ({ ...prev, localPath: event.target.value }))
            }
            placeholder="本地仓库路径（例如：D:/code/react）"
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
          />
          <button type="submit" disabled={isBusy("addRepo")}>
            {isBusy("addRepo") ? "处理中..." : "添加并扫描"}
          </button>
        </form>
          </section>

          <section className="panel">
            <h2>互联网仓库</h2>
            <form onSubmit={handleRemoteSync} className="form remote-form">
              <input
                value={remoteForm.remoteUrl}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, remoteUrl: event.target.value }))
                }
                placeholder="远程仓库地址（例如：https://github.com/user/repo.git）"
              />
              <input
                value={remoteForm.targetPath}
                onChange={(event) =>
                  setRemoteForm((prev) => ({ ...prev, targetPath: event.target.value }))
                }
                placeholder="本地目标路径（sync/clone-only 新仓库时必填）"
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
            <div className="scheduler-row">
              <label className="checkbox-line">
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
              <label>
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
              <button type="button" onClick={runSchedulerNow} disabled={loading}>
                立即更新一次
              </button>
              <span className="muted">
                上次更新：{scheduler.lastRunAt ? new Date(scheduler.lastRunAt).toLocaleString() : "暂无"}
              </span>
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
                  <td className="summary-cell truncate-cell" title={repo.readmeSummary || "暂无简介"}>
                    {repo.readmeSummary || "暂无简介"}
                  </td>
                  <td className="summary-cell">
                    <div>{repo.projectInfo?.projectType || "未知"} / {repo.projectInfo?.framework || "未知"}</div>
                    <div className="muted">
                      {(repo.projectInfo?.mainDeps || []).slice(0, 4).join(", ") || "无核心依赖信息"}
                    </div>
                  </td>
                  <td className="truncate-cell" title={repo.description || "暂无备注"}>
                    {repo.description || "暂无备注"}
                  </td>
                  <td>{repo.licenseInfo?.licenseType || "无许可证"}</td>
                  <td>
                    <span className={`risk-${repo.licenseInfo?.riskLevel || "high"}`}>
                      {repo.licenseInfo?.riskLevel || "high"}
                    </span>
                  </td>
                  <td>{repo.gitInfo?.currentBranch || "unknown"}</td>
                  <td>{repo.language || "未知"}</td>
                  <td>{repo.projectInfo?.framework || "未知"}</td>
                  <td>
                    {repo.remoteUrl ? (
                      <>
                        <div>{repo.schedule?.enabled ? "已启用" : "未启用"}</div>
                        <div className="muted">
                          {repo.schedule?.enabled
                            ? `${repo.schedule?.intervalMinutes || 60} 分钟/次`
                            : "不自动更新"}
                        </div>
                      </>
                    ) : (
                      <span className="muted">无远程</span>
                    )}
                  </td>
                  <td className="path-cell">{repo.localPath}</td>
                  <td>
                    <div className="action-cell">
                      <button type="button" onClick={() => loadDetail(repo, "overview")}>
                        详情
                      </button>
                      <button type="button" onClick={() => handleRescan(repo.id)} disabled={isBusy(`rescan:${repo.id}`)}>
                        重扫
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

          <section className="panel">
            <div className="toolbar">
              <h2>更新历史</h2>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={handleClearHistory}
                  disabled={isBusy("historyClear") || !(scheduler.runHistory || []).length}
                >
                  清空日志
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setHistorySectionOpen((v) => !v)}
                >
                  {historySectionOpen ? "收起" : "展开"}
                </button>
              </div>
            </div>
            {historySectionOpen ? (
              <>
                <div className="pagination-row">
                  <input
                    value={historyKeyword}
                    onChange={(event) => {
                      setHistoryKeyword(event.target.value);
                      setHistoryPage(1);
                    }}
                    placeholder="查询历史（时间/状态/仓库名/失败原因）"
                  />
                  <label>
                    每页
                    <select
                      value={historyPageSize}
                      onChange={(event) => {
                        setHistoryPageSize(Number(event.target.value));
                        setHistoryPage(1);
                      }}
                    >
                      <option value={5}>5</option>
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                    </select>
                  </label>
                </div>
                <ul className="detail-list">
                  {pagedHistory.map((record, idx) => {
                    const key = `${record.startedAt}-${idx}`;
                    return (
                      <li key={key}>
                        <strong>
                          {new Date(record.startedAt).toLocaleString()} - 成功 {record.successCount}/{record.total}
                        </strong>
                        <p className="muted">失败 {record.failCount} 个</p>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => toggleHistoryExpand(key)}
                        >
                          {expandedHistoryKeys.includes(key) ? "收起详情" : "展开详情"}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => handleDeleteHistoryRecord(record.startedAt)}
                          disabled={isBusy(`historyDelete:${record.startedAt || ""}`)}
                        >
                          删除
                        </button>
                        {expandedHistoryKeys.includes(key) ? (
                          <ul className="history-detail-list">
                            {(() => {
                              const filtered = (record.results || []).filter((item) =>
                                failOnlyHistoryKeys.includes(key) ? !item.success : true,
                              );
                              return (
                                <>
                                  <label className="checkbox-line">
                                    <input
                                      type="checkbox"
                                      checked={failOnlyHistoryKeys.includes(key)}
                                      onChange={() => toggleHistoryFailOnly(key)}
                                    />
                                    只看失败项
                                  </label>
                                  {filtered.map((item) => (
                                    <li key={`${item.id}-${item.name}`}>
                                      <span>{item.name}</span>
                                      <span className={item.success ? "risk-low" : "risk-high"}>
                                        {item.success ? "成功" : `失败：${item.message || "未知错误"}`}
                                      </span>
                                    </li>
                                  ))}
                                  {!filtered.length ? <li className="muted">当前筛选下无结果</li> : null}
                                </>
                              );
                            })()}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                  {!pagedHistory.length ? <li className="muted">暂无历史记录</li> : null}
                </ul>
                <div className="pagination-row">
                  <button type="button" onClick={() => setHistoryPage((p) => Math.max(p - 1, 1))} disabled={historyPage <= 1}>
                    上一页
                  </button>
                  <span>
                    第 {historyPage} / {historyTotalPages} 页
                  </span>
                  <button
                    type="button"
                    onClick={() => setHistoryPage((p) => Math.min(p + 1, historyTotalPages))}
                    disabled={historyPage >= historyTotalPages}
                  >
                    下一页
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">点击“展开”查看更新历史</p>
            )}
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
              <div style={{ marginTop: "10px" }}>
                <label>
                  更新间隔（分钟）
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
              </div>
              <div style={{ marginTop: "12px", display: "flex", gap: "8px" }}>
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
    </div>
  );
}

export default App;
