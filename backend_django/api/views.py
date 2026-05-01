import json
import os
import subprocess
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET

from .scanner import now_iso, scan_repository
from .services import (
    build_tree,
    ensure_git_repo,
    execute_auto_pull,
    normalize_remote_url,
    normalize_schedule,
    operation_logger,
    pull_repo,
    remove_repo_files,
)
from .storage import read_kv, read_logs, read_repositories, read_settings, write_kv, write_settings
from .storage import delete_repository_by_id, get_repository_by_id, upsert_repository

REMOTE_BATCH_TASKS = {}
REMOTE_BATCH_TASKS_LOCK = threading.RLock()


def persist_batch_tasks():
    with REMOTE_BATCH_TASKS_LOCK:
        all_tasks = list(REMOTE_BATCH_TASKS.values())
    all_tasks.sort(key=lambda x: x.get("startedAt") or "", reverse=True)
    write_kv("remote_batch_tasks", all_tasks[:50])


def load_batch_tasks():
    saved = read_kv("remote_batch_tasks", [])
    if not isinstance(saved, list):
        return
    with REMOTE_BATCH_TASKS_LOCK:
        for task in saved:
            if isinstance(task, dict) and task.get("taskId"):
                REMOTE_BATCH_TASKS[task["taskId"]] = task


load_batch_tasks()


def ok(data=None, message=None, status=200):
    payload = {"success": True, "data": data}
    if message:
        payload["message"] = message
    return JsonResponse(payload, status=status)


def fail(message, status=400):
    return JsonResponse({"success": False, "message": str(message)}, status=status)


def body(request):
    if not request.body:
        return {}
    try:
        return json.loads(request.body.decode("utf-8"))
    except Exception:
        return {}


def update_repo_last_result(repo, success, message):
    if not repo:
        return None
    at = now_iso()
    updated = {
        **repo,
        "schedule": normalize_schedule(
            {
                **(repo.get("schedule") or {}),
                "lastRunAt": at,
                "lastResult": {"success": bool(success), "message": str(message or ""), "at": at},
            }
        ),
    }
    upsert_repository(updated)
    return updated


def sync_remote_once(payload):
    remote_url = payload.get("remoteUrl")
    target_path = payload.get("targetPath")
    folder_name = payload.get("folderName")
    description = (payload.get("description") or "").strip()
    tags = payload.get("tags") if isinstance(payload.get("tags"), list) else []
    mode = payload.get("mode") or "sync"
    if not remote_url:
        return {"success": False, "status": 400, "message": "remoteUrl 必填"}
    if mode not in ["sync", "update-only", "clone-only"]:
        return {"success": False, "status": 400, "message": "mode 仅支持 sync/update-only/clone-only"}

    repos = read_repositories()
    normalized = normalize_remote_url(remote_url)
    idx = next((i for i, x in enumerate(repos) if normalize_remote_url(x.get("remoteUrl")) == normalized), -1)

    if idx >= 0:
        if mode == "clone-only":
            return {"success": False, "status": 409, "message": "仓库已存在，clone-only 模式不可更新"}
        cur = repos[idx]
        step, error, finalize = operation_logger(
            "remote-sync-update",
            repo_id=cur.get("id"),
            repo_name=cur.get("name"),
            target=cur.get("remoteUrl"),
        )
        try:
            step("命中已存在仓库，开始远程同步", {"mode": mode, "repoId": cur.get("id")})
            step("执行命令", {"command": "git pull", "cwd": cur["localPath"]})
            pull_repo(cur["localPath"])
            step("开始扫描仓库", {"command": "scan_repository(localPath, remoteUrl)"})
            scanned = scan_repository(cur["localPath"], cur.get("remoteUrl"))
            updated = update_repo_last_result(
                {**cur, **scanned, "schedule": normalize_schedule(cur.get("schedule"))},
                True,
                "远程仓库已更新",
            )
            upsert_repository(updated)
            step("远程同步完成", {"success": True})
            finalize("success")
            return {"success": True, "status": 200, "message": "远程仓库已更新", "data": updated}
        except Exception as e:
            update_repo_last_result(cur, False, str(e))
            error("远程同步失败", {"reason": str(e)})
            finalize("failed")
            return {"success": False, "status": 500, "message": str(e)}

    if mode == "update-only":
        return {"success": False, "status": 404, "message": "仓库不存在，update-only 模式不可克隆"}
    if not target_path:
        return {"success": False, "status": 400, "message": "新仓库需要提供 targetPath"}

    safe_folder = (folder_name or remote_url.rstrip("/").split("/")[-1].removesuffix(".git")).strip()
    absolute = str((Path(target_path) / safe_folder).resolve())
    if os.path.exists(absolute):
        return {"success": False, "status": 409, "message": f"目标目录已存在：{absolute}，请修改文件夹名或目标路径"}

    step, error, finalize = operation_logger(
        "remote-sync-clone",
        repo_id=None,
        repo_name=None,
        target=remote_url,
    )
    try:
        step("开始克隆新仓库", {"mode": mode, "remoteUrl": remote_url, "targetPath": absolute})
        step("执行命令", {"command": f"git clone {remote_url} {absolute}", "cwd": str(Path(absolute).parent)})
        subprocess.check_call(["git", "clone", remote_url, absolute])
        step("开始扫描仓库", {"command": "scan_repository(localPath, remoteUrl)"})
        scanned = scan_repository(absolute, remote_url)
        now = now_iso()
        created = {
            "id": str(uuid.uuid4()),
            **scanned,
            "description": description or scanned.get("readmeSummary") or "",
            "tags": tags,
            "schedule": normalize_schedule(None),
            "addedAt": now,
            "lastScannedAt": now,
        }
        upsert_repository(created)
        step("新仓库同步完成", {"repoId": created["id"], "repoName": created.get("name")})
        finalize("success")
        return {"success": True, "status": 201, "message": "远程仓库已摘取并添加", "data": created}
    except Exception as e:
        error("新仓库同步失败", {"reason": str(e)})
        finalize("failed")
        return {"success": False, "status": 500, "message": str(e)}


def create_remote_batch_task(data):
    remote_urls = data.get("remoteUrls")
    if not isinstance(remote_urls, list) or not remote_urls:
        return {"success": False, "status": 400, "message": "remoteUrls 必须是非空数组"}
    normalized_urls = [str(url).strip() for url in remote_urls if str(url).strip()]
    if not normalized_urls:
        return {"success": False, "status": 400, "message": "remoteUrls 不能为空"}

    task_id = str(uuid.uuid4())
    task = {
        "taskId": task_id,
        "status": "running",
        "cancelRequested": False,
        "targetPath": data.get("targetPath") or "",
        "mode": data.get("mode") or "sync",
        "description": data.get("description") or "",
        "startedAt": now_iso(),
        "endedAt": None,
        "total": len(normalized_urls),
        "completed": 0,
        "successCount": 0,
        "failCount": 0,
        "progress": 0,
        "items": [
            {
                "index": idx,
                "remoteUrl": remote_url,
                "status": "pending",
                "message": "",
                "startedAt": None,
                "endedAt": None,
                "repoId": None,
                "repoName": None,
            }
            for idx, remote_url in enumerate(normalized_urls)
        ],
    }
    with REMOTE_BATCH_TASKS_LOCK:
        REMOTE_BATCH_TASKS[task_id] = task
    persist_batch_tasks()

    shared_options = {
        "targetPath": data.get("targetPath"),
        "mode": data.get("mode") or "sync",
        "description": data.get("description") or "",
        "tags": data.get("tags") if isinstance(data.get("tags"), list) else [],
    }

    def run_batch():
        def run_one(item):
            with REMOTE_BATCH_TASKS_LOCK:
                if task.get("cancelRequested"):
                    item["status"] = "cancelled"
                    item["startedAt"] = now_iso()
                    item["endedAt"] = now_iso()
                    item["message"] = "任务已取消"
                    return {"success": False, "cancelled": True, "message": "任务已取消"}
                item["status"] = "running"
                item["startedAt"] = now_iso()
            payload = {**shared_options, "remoteUrl": item["remoteUrl"], "folderName": None}
            result = sync_remote_once(payload)
            with REMOTE_BATCH_TASKS_LOCK:
                item["endedAt"] = now_iso()
                item["status"] = "success" if result.get("success") else "failed"
                item["message"] = result.get("message") or ""
                if result.get("data"):
                    item["repoId"] = result["data"].get("id")
                    item["repoName"] = result["data"].get("name")
            persist_batch_tasks()
            return result

        workers = min(max(len(task["items"]), 1), 6)
        with ThreadPoolExecutor(max_workers=workers) as executor:
            futures = {executor.submit(run_one, item): item for item in task["items"]}
            for fut in as_completed(futures):
                result = fut.result()
                with REMOTE_BATCH_TASKS_LOCK:
                    task["completed"] += 1
                    if result.get("cancelled"):
                        pass
                    elif result.get("success"):
                        task["successCount"] += 1
                    else:
                        task["failCount"] += 1
                    task["progress"] = int((task["completed"] / task["total"]) * 100)
                persist_batch_tasks()
        with REMOTE_BATCH_TASKS_LOCK:
            task["status"] = "cancelled" if task.get("cancelRequested") else "finished"
            task["endedAt"] = now_iso()
        persist_batch_tasks()

    threading.Thread(target=run_batch, daemon=True).start()
    return {"success": True, "status": 201, "data": {"taskId": task_id}, "message": "批量拉取任务已创建"}


@require_GET
def health(_request):
    return ok({"status": "ok"})


@require_GET
def stats(_request):
    repos = read_repositories()
    total_size = round(sum(float((x.get("sizeInfo") or {}).get("totalSizeMB") or 0) for x in repos), 2)
    def group(items, fn):
        out = {}
        for i in items:
            k = fn(i) or "未知"
            out[k] = out.get(k, 0) + 1
        return out
    data = {
        "totalCount": len(repos),
        "totalSizeMB": total_size,
        "languageDistribution": group(repos, lambda r: r.get("language")),
        "tagDistribution": group([{"t": t} for r in repos for t in (r.get("tags") or [])], lambda x: x["t"]),
        "licenseDistribution": group(repos, lambda r: (r.get("licenseInfo") or {}).get("licenseType") or "无许可证"),
        "riskDistribution": group(repos, lambda r: (r.get("licenseInfo") or {}).get("riskLevel") or "high"),
        "projectTypeDistribution": group(repos, lambda r: (r.get("projectInfo") or {}).get("projectType") or "未知"),
        "activityDistribution": group(repos, lambda r: (r.get("activityInfo") or {}).get("status") or "unknown"),
        "topSizeRepositories": [{"id": r["id"], "name": r.get("name"), "sizeMB": float((r.get("sizeInfo") or {}).get("totalSizeMB") or 0)} for r in sorted(repos, key=lambda x: float((x.get("sizeInfo") or {}).get("totalSizeMB") or 0), reverse=True)[:10]],
    }
    return ok(data)


@require_GET
def tags(_request):
    repos = read_repositories()
    counter = {}
    for repo in repos:
        for t in repo.get("tags") or []:
            counter[t] = counter.get(t, 0) + 1
    return ok(sorted([{"name": k, "count": v} for k, v in counter.items()], key=lambda x: x["count"], reverse=True))


@csrf_exempt
def scheduler(request):
    if request.method == "GET":
        return ok(read_settings())
    if request.method == "POST":
        data = body(request)
        current = read_settings()
        next_data = {
            **current,
            "autoPullEnabled": data.get("autoPullEnabled") if isinstance(data.get("autoPullEnabled"), bool) else current["autoPullEnabled"],
            "intervalMinutes": max(int(data.get("intervalMinutes") or current.get("intervalMinutes") or 60), 1),
        }
        write_settings(next_data)
        return ok(next_data, "定时更新配置已保存")
    return fail("Method Not Allowed", 405)


@csrf_exempt
def scheduler_run(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    try:
        return ok(execute_auto_pull(), "已执行一次更新任务")
    except Exception as e:
        return fail(str(e), 500)


@csrf_exempt
def scheduler_history_clear(request):
    if request.method != "DELETE":
        return fail("Method Not Allowed", 405)
    s = read_settings()
    s["runHistory"] = []
    write_settings(s)
    return ok(s, "更新历史已清空")


@csrf_exempt
def scheduler_history_delete(request, started_at):
    if request.method != "DELETE":
        return fail("Method Not Allowed", 405)
    s = read_settings()
    history = s.get("runHistory") or []
    next_history = [x for x in history if str(x.get("startedAt") or "") != started_at]
    if len(next_history) == len(history):
        return fail("未找到对应历史记录", 404)
    s["runHistory"] = next_history
    write_settings(s)
    return ok(s, "历史记录已删除")


@require_GET
def system_select_folder(_request):
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        picked = filedialog.askdirectory(title="请选择项目目录")
        root.destroy()
        if not picked:
            return fail("未选择文件夹或系统不支持目录选择器", 400)
        return ok({"path": picked})
    except Exception:
        return fail("未选择文件夹或系统不支持目录选择器", 400)


@csrf_exempt
def system_open_folder(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    data = body(request)
    raw_path = str(data.get("path") or "").strip()
    if not raw_path:
        return fail("path 必填", 400)
    target = str(Path(raw_path).resolve())
    if not os.path.exists(target):
        return fail(f"路径不存在：{target}", 404)
    if not os.path.isdir(target):
        return fail("该路径不是文件夹", 400)
    try:
        if os.name == "nt":
            os.startfile(target)  # type: ignore[attr-defined]
        elif os.uname().sysname == "Darwin":
            subprocess.Popen(["open", target])
        else:
            subprocess.Popen(["xdg-open", target])
        return ok({"path": target}, "已打开文件夹")
    except Exception as e:
        return fail(f"打开文件夹失败：{e}", 500)


@csrf_exempt
def repositories_root(request):
    if request.method == "GET":
        repos = read_repositories()
        q = request.GET
        search = str(q.get("search") or "").lower()
        language = q.get("language")
        license_type = q.get("license")
        risk = q.get("riskLevel")
        def keep(repo):
            match_search = not search or search in str(repo.get("name", "")).lower() or search in str(repo.get("description", "")).lower() or search in str(repo.get("localPath", "")).lower()
            match_lang = not language or repo.get("language") == language
            match_license = not license_type or (repo.get("licenseInfo") or {}).get("licenseType") == license_type
            match_risk = not risk or (repo.get("licenseInfo") or {}).get("riskLevel") == risk
            return match_search and match_lang and match_license and match_risk
        return ok([r for r in repos if keep(r)])
    if request.method == "POST":
        data = body(request)
        logger = operation_logger("add-local-repository", target=data.get("localPath"))
        step, error, finalize = logger
        try:
            local_path = data.get("localPath")
            remote_url = data.get("remoteUrl")
            description = (data.get("description") or "").strip()
            tags = data.get("tags") if isinstance(data.get("tags"), list) else []
            if not local_path:
                error("参数校验失败：localPath 必填")
                finalize("failed")
                return fail("localPath 必填", 400)
            absolute = ensure_git_repo(local_path)
            repos = read_repositories()
            if any(str(Path(r.get("localPath", "")).resolve()) == absolute for r in repos):
                return fail("该仓库路径已存在，已自动去重", 409)
            if remote_url and any(normalize_remote_url(r.get("remoteUrl")) == normalize_remote_url(remote_url) for r in repos):
                return fail("该远程仓库已存在，已自动去重", 409)
            scanned = scan_repository(absolute, remote_url)
            final_desc = description or (scanned.get("readmeSummary") or f"{(scanned.get('projectInfo') or {}).get('projectType','未知项目')}（{(scanned.get('projectInfo') or {}).get('framework','未知框架')}）")
            now = now_iso()
            created = {"id": str(uuid.uuid4()), **scanned, "description": final_desc, "tags": tags, "schedule": normalize_schedule(None), "addedAt": now, "lastScannedAt": now}
            upsert_repository(created)
            step("仓库写入完成", {"repoId": created["id"], "name": created.get("name")})
            finalize("success")
            return ok(created, status=201)
        except Exception as e:
            error(f"添加仓库失败：{e}")
            finalize("failed")
            return fail(str(e), 400)
    return fail("Method Not Allowed", 405)


@csrf_exempt
def repository_item(request, repo_id):
    cur = get_repository_by_id(repo_id)
    if not cur:
        return fail("仓库不存在", 404)
    if request.method == "PUT":
        payload = body(request)
        updated = {**cur, **payload, "id": cur["id"], "localPath": cur["localPath"], "lastScannedAt": cur.get("lastScannedAt")}
        upsert_repository(updated)
        return ok(updated)
    if request.method == "DELETE":
        delete_repository_by_id(repo_id)
        return JsonResponse({"success": True, "message": "已从列表移除（未删除磁盘文件）"})
    return fail("Method Not Allowed", 405)


@csrf_exempt
def repository_destroy(request, repo_id):
    if request.method != "DELETE":
        return fail("Method Not Allowed", 405)
    cur = get_repository_by_id(repo_id)
    if not cur:
        return fail("仓库不存在", 404)
    remove_repo_files(cur.get("localPath") or "")
    delete_repository_by_id(repo_id)
    return JsonResponse({"success": True, "message": "仓库已删除（含磁盘文件）"})


@csrf_exempt
def repository_scan(request, repo_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    cur = get_repository_by_id(repo_id)
    if not cur:
        return fail("仓库不存在", 404)
    scanned = scan_repository(cur["localPath"], cur.get("remoteUrl"))
    updated = {**cur, **scanned, "id": cur["id"], "addedAt": cur.get("addedAt"), "description": cur.get("description"), "tags": cur.get("tags") or [], "schedule": normalize_schedule(cur.get("schedule")), "lastScannedAt": now_iso()}
    upsert_repository(updated)
    return ok(updated)


@csrf_exempt
def repository_schedule(request, repo_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    cur = get_repository_by_id(repo_id)
    if not cur:
        return fail("仓库不存在", 404)
    data = body(request)
    next_schedule = normalize_schedule(
        {
            **(cur.get("schedule") or {}),
            "enabled": data.get("enabled"),
            "mode": data.get("mode"),
            "intervalMinutes": data.get("intervalMinutes"),
            "timeOfDay": data.get("timeOfDay"),
            "weekday": data.get("weekday"),
            "dayOfMonth": data.get("dayOfMonth"),
            "everyDays": data.get("everyDays"),
            "onceAt": data.get("onceAt"),
            "startDate": data.get("startDate"),
        }
    )
    updated = {**cur, "schedule": next_schedule}
    upsert_repository(updated)
    return ok(updated, "定时更新配置已保存")


@csrf_exempt
def repository_schedule_run(request, repo_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    cur = get_repository_by_id(repo_id)
    if not cur:
        return fail("仓库不存在", 404)
    step, error, finalize = operation_logger(
        "repo-schedule-run",
        repo_id=cur.get("id"),
        repo_name=cur.get("name"),
        target=cur.get("remoteUrl"),
    )
    try:
        step("开始执行单仓更新", {"repoId": cur.get("id"), "repoName": cur.get("name")})
        step("执行命令", {"command": "git pull", "cwd": cur["localPath"]})
        pull_repo(cur["localPath"])
        step("开始扫描仓库", {"command": "scan_repository(localPath, remoteUrl)"})
        scanned = scan_repository(cur["localPath"], cur.get("remoteUrl"))
        at = now_iso()
        updated = {**cur, **scanned, "description": cur.get("description"), "tags": cur.get("tags") or [], "schedule": normalize_schedule({**(cur.get("schedule") or {}), "lastRunAt": at, "lastResult": {"success": True, "message": "单仓更新成功", "at": at}}), "lastScannedAt": at}
        upsert_repository(updated)
        step("单仓更新完成", {"updatedAt": at, "success": True})
        finalize("success")
        return ok(updated, "已执行单仓更新（含 pull + scan）")
    except Exception as e:
        update_repo_last_result(cur, False, str(e))
        error("单仓更新失败", {"reason": str(e)})
        finalize("failed")
        return fail(str(e), 500)


@require_GET
def repository_license_detail(_request, repo_id):
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    info = repo.get("licenseInfo") or None
    return ok({"licenseInfo": info, "licenseText": (info or {}).get("licenseText") if info else None})


@csrf_exempt
def repository_pull(request, repo_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    step, error, finalize = operation_logger(
        "pull-repository",
        repo_id=repo.get("id"),
        repo_name=repo.get("name"),
        target=repo.get("remoteUrl"),
    )
    try:
        step("开始执行 pull", {"repoId": repo.get("id"), "repoName": repo.get("name")})
        step("执行命令", {"command": "git pull", "cwd": repo["localPath"]})
        out = subprocess.check_output(["git", "pull"], cwd=repo["localPath"], stderr=subprocess.STDOUT).decode("utf-8", errors="ignore")
        update_repo_last_result(repo, True, "pull 完成")
        step("pull 完成", {"output": out[-1000:]})
        finalize("success")
        return ok({"raw": out}, "pull 完成")
    except Exception as e:
        update_repo_last_result(repo, False, str(e))
        error("pull 失败", {"reason": str(e)})
        finalize("failed")
        return fail(str(e), 500)


@require_GET
def repository_branches(_request, repo_id):
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    try:
        out = subprocess.check_output(["git", "branch", "--format=%(refname:short)"], cwd=repo["localPath"]).decode("utf-8", errors="ignore")
        return ok([x.strip() for x in out.splitlines() if x.strip()])
    except Exception as e:
        return fail(str(e), 500)


@require_GET
def repository_log(request, repo_id):
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    count = max(int(request.GET.get("count") or 20), 1)
    try:
        fmt = "%H%x1f%an%x1f%cI%x1f%s"
        out = subprocess.check_output(["git", "log", f"-n{count}", f"--pretty=format:{fmt}"], cwd=repo["localPath"]).decode("utf-8", errors="ignore")
        items = []
        for line in out.splitlines():
            parts = line.split("\x1f")
            if len(parts) == 4:
                items.append({"hash": parts[0], "author_name": parts[1], "date": parts[2], "message": parts[3]})
        return ok(items)
    except Exception as e:
        return fail(str(e), 500)


@require_GET
def repository_readme(_request, repo_id):
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    for name in ["README.md", "README.txt", "README"]:
        p = os.path.join(repo["localPath"], name)
        if os.path.exists(p):
            return ok({"fileName": name, "content": Path(p).read_text(encoding="utf-8", errors="ignore")})
    return ok(None, "未找到 README")


@require_GET
def repository_tree(_request, repo_id):
    repo = next((x for x in read_repositories() if x.get("id") == repo_id), None)
    if not repo:
        return fail("仓库不存在", 404)
    try:
        return ok(build_tree(repo["localPath"]))
    except Exception as e:
        return fail(str(e), 500)


@csrf_exempt
def repositories_batch_scan(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    ids = body(request).get("ids") or []
    if not ids:
        return fail("ids 不能为空", 400)
    repos = read_repositories()
    id_set = set(ids)
    result = []
    for repo in repos:
        if repo.get("id") not in id_set:
            continue
        try:
            scanned = scan_repository(repo["localPath"], repo.get("remoteUrl"))
            updated = {**repo, **scanned, "id": repo["id"], "addedAt": repo.get("addedAt"), "description": repo.get("description"), "tags": repo.get("tags") or [], "lastScannedAt": now_iso()}
            upsert_repository(updated)
            result.append({"id": repo["id"], "success": True})
        except Exception as e:
            result.append({"id": repo["id"], "success": False, "message": str(e)})
    return ok(result)


@csrf_exempt
def repositories_batch_pull(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    ids = body(request).get("ids") or []
    if not ids:
        return fail("ids 不能为空", 400)
    repos = {r["id"]: r for r in read_repositories()}

    def run_one(repo_id):
        repo = repos.get(repo_id)
        if not repo:
            return {"id": repo_id, "success": False, "message": "仓库不存在"}
        step, error, finalize = operation_logger(
            "batch-pull-repository",
            repo_id=repo.get("id"),
            repo_name=repo.get("name"),
            target=repo.get("remoteUrl"),
        )
        try:
            step("开始批量并发更新中的单仓 pull", {"repoId": repo.get("id"), "repoName": repo.get("name")})
            step("执行命令", {"command": "git pull", "cwd": repo["localPath"]})
            out = subprocess.check_output(["git", "pull"], cwd=repo["localPath"], stderr=subprocess.STDOUT).decode("utf-8", errors="ignore")
            step("开始扫描仓库", {"command": "scan_repository(localPath, remoteUrl)"})
            scanned = scan_repository(repo["localPath"], repo.get("remoteUrl"))
            at = now_iso()
            updated = {
                **repo,
                **scanned,
                "schedule": normalize_schedule(
                    {
                        **(repo.get("schedule") or {}),
                        "lastRunAt": at,
                        "lastResult": {"success": True, "message": "批量更新成功", "at": at},
                    }
                ),
                "lastScannedAt": at,
            }
            upsert_repository(updated)
            step("单仓更新成功", {"output": out[-1000:], "updatedAt": at})
            finalize("success")
            return {"id": repo_id, "success": True}
        except Exception as e:
            at = now_iso()
            failed = {
                **repo,
                "schedule": normalize_schedule(
                    {
                        **(repo.get("schedule") or {}),
                        "lastRunAt": at,
                        "lastResult": {"success": False, "message": str(e), "at": at},
                    }
                ),
            }
            upsert_repository(failed)
            error("单仓 pull 失败", {"reason": str(e)})
            finalize("failed")
            return {"id": repo_id, "success": False, "message": str(e)}

    results = []
    workers = min(max(len(ids), 1), 8)
    with ThreadPoolExecutor(max_workers=workers) as executor:
        future_map = {executor.submit(run_one, repo_id): repo_id for repo_id in ids}
        for fut in as_completed(future_map):
            results.append(fut.result())
    return ok(results)


@require_GET
def repositories_logs_list(request):
    repo_id = request.GET.get("repoId")
    status = request.GET.get("status")
    type_name = request.GET.get("type")
    limit = min(max(int(request.GET.get("limit") or 100), 1), 500)
    logs = read_logs()
    if repo_id:
        logs = [x for x in logs if x.get("repoId") == repo_id]
    if status:
        logs = [x for x in logs if x.get("status") == status]
    if type_name:
        logs = [x for x in logs if x.get("type") == type_name]
    return ok(logs[:limit])


@csrf_exempt
def clone_repo(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    data = body(request)
    remote = data.get("remoteUrl")
    target = data.get("targetPath")
    description = (data.get("description") or "").strip()
    tags = data.get("tags") if isinstance(data.get("tags"), list) else []
    if not remote or not target:
        return fail("remoteUrl 和 targetPath 必填", 400)
    try:
        subprocess.check_call(["git", "clone", remote, str(Path(target).resolve())])
        scanned = scan_repository(target, remote)
        now = now_iso()
        created = {"id": str(uuid.uuid4()), **scanned, "description": description or scanned.get("readmeSummary") or "", "tags": tags, "schedule": normalize_schedule(None), "addedAt": now, "lastScannedAt": now}
        upsert_repository(created)
        return ok(created, status=201)
    except Exception as e:
        return fail(str(e), 500)


@csrf_exempt
def remote_sync(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    result = sync_remote_once(body(request))
    if result.get("success"):
        return ok(result.get("data"), result.get("message"), status=result.get("status", 200))
    return fail(result.get("message"), result.get("status", 400))


@csrf_exempt
def remote_batch_sync_create(request):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    result = create_remote_batch_task(body(request))
    if result.get("success"):
        return ok(result.get("data"), result.get("message"), status=result.get("status", 201))
    return fail(result.get("message"), result.get("status", 400))


@require_GET
def remote_batch_sync_detail(_request, task_id):
    with REMOTE_BATCH_TASKS_LOCK:
        task = REMOTE_BATCH_TASKS.get(task_id)
        if not task:
            return fail("任务不存在", 404)
        # 返回副本，避免并发修改导致序列化不稳定
        task_copy = json.loads(json.dumps(task, ensure_ascii=False))
    return ok(task_copy)


@require_GET
def remote_batch_sync_list(_request):
    with REMOTE_BATCH_TASKS_LOCK:
        tasks = list(REMOTE_BATCH_TASKS.values())
    tasks.sort(key=lambda x: x.get("startedAt") or "", reverse=True)
    return ok(tasks[:20])


@csrf_exempt
def remote_batch_sync_edit(request, task_id):
    if request.method not in ["POST", "PUT", "PATCH"]:
        return fail("Method Not Allowed", 405)
    data = body(request)
    with REMOTE_BATCH_TASKS_LOCK:
        task = REMOTE_BATCH_TASKS.get(task_id)
        if not task:
            return fail("任务不存在", 404)
        if task.get("status") == "running":
            return fail("任务运行中，无法编辑", 400)
        mode = data.get("mode", task.get("mode", "sync"))
        if mode not in ["sync", "update-only", "clone-only"]:
            return fail("mode 仅支持 sync/update-only/clone-only", 400)
        task["targetPath"] = str(data.get("targetPath") or "")
        task["mode"] = mode
        task["description"] = str(data.get("description") or "")
    persist_batch_tasks()
    return ok(task, "任务配置已更新")


@csrf_exempt
def remote_batch_sync_delete_one(request, task_id):
    if request.method != "DELETE":
        return fail("Method Not Allowed", 405)
    with REMOTE_BATCH_TASKS_LOCK:
        task = REMOTE_BATCH_TASKS.get(task_id)
        if not task:
            return fail("任务不存在", 404)
        if task.get("status") == "running":
            return fail("任务运行中，无法删除，请先取消", 400)
        REMOTE_BATCH_TASKS.pop(task_id, None)
    persist_batch_tasks()
    return ok({"taskId": task_id}, "任务已删除")


@csrf_exempt
def remote_batch_sync_delete_batch(request):
    if request.method != "DELETE":
        return fail("Method Not Allowed", 405)
    data = body(request)
    task_ids = data.get("taskIds")
    if not isinstance(task_ids, list) or not task_ids:
        return fail("taskIds 必须是非空数组", 400)
    deleted = []
    skipped = []
    with REMOTE_BATCH_TASKS_LOCK:
        for task_id in [str(x).strip() for x in task_ids if str(x).strip()]:
            task = REMOTE_BATCH_TASKS.get(task_id)
            if not task:
                skipped.append({"taskId": task_id, "reason": "任务不存在"})
                continue
            if task.get("status") == "running":
                skipped.append({"taskId": task_id, "reason": "任务运行中，无法删除"})
                continue
            REMOTE_BATCH_TASKS.pop(task_id, None)
            deleted.append(task_id)
    persist_batch_tasks()
    return ok({"deleted": deleted, "skipped": skipped}, "批量删除已执行")


@csrf_exempt
def remote_batch_sync_cancel(request, task_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    with REMOTE_BATCH_TASKS_LOCK:
        task = REMOTE_BATCH_TASKS.get(task_id)
        if not task:
            return fail("任务不存在", 404)
        if task.get("status") in ["finished", "failed", "cancelled"]:
            return ok(task, "任务已结束，无法取消")
        task["cancelRequested"] = True
    persist_batch_tasks()
    return ok({"taskId": task_id}, "已请求取消任务")


@csrf_exempt
def remote_batch_sync_retry_failed(request, task_id):
    if request.method != "POST":
        return fail("Method Not Allowed", 405)
    req_body = body(request)
    with REMOTE_BATCH_TASKS_LOCK:
        task = REMOTE_BATCH_TASKS.get(task_id)
        if not task:
            return fail("任务不存在", 404)
        if task.get("status") == "running":
            return fail("任务运行中，无法重试，请稍后再试", 400)
        failed_items = [
            item for item in task.get("items", [])
            if item.get("status") == "failed" and item.get("remoteUrl")
        ]
        if not failed_items:
            return fail("没有可重试的失败项", 400)
        for item in failed_items:
            item["status"] = "pending"
            item["message"] = ""
            item["startedAt"] = None
            item["endedAt"] = None
        task["status"] = "running"
        task["cancelRequested"] = False
        task["endedAt"] = None
        task["successCount"] = len([x for x in task.get("items", []) if x.get("status") == "success"])
        task["failCount"] = 0
        task["completed"] = task["successCount"]
        task["progress"] = int((task["completed"] / max(task.get("total") or 1, 1)) * 100)
    persist_batch_tasks()

    shared_options = {
        "targetPath": req_body.get("targetPath"),
        "mode": req_body.get("mode") or "sync",
        "description": req_body.get("description") or "",
        "tags": req_body.get("tags") if isinstance(req_body.get("tags"), list) else [],
    }

    def run_retry_batch():
        def run_one(item):
            with REMOTE_BATCH_TASKS_LOCK:
                if task.get("cancelRequested"):
                    item["status"] = "cancelled"
                    item["startedAt"] = now_iso()
                    item["endedAt"] = now_iso()
                    item["message"] = "任务已取消"
                    return {"success": False, "cancelled": True, "message": "任务已取消"}
                item["status"] = "running"
                item["startedAt"] = now_iso()
            payload = {**shared_options, "remoteUrl": item["remoteUrl"], "folderName": None}
            result = sync_remote_once(payload)
            with REMOTE_BATCH_TASKS_LOCK:
                item["endedAt"] = now_iso()
                item["status"] = "success" if result.get("success") else "failed"
                item["message"] = result.get("message") or ""
                if result.get("data"):
                    item["repoId"] = result["data"].get("id")
                    item["repoName"] = result["data"].get("name")
            persist_batch_tasks()
            return result

        workers = min(max(len(failed_items), 1), 6)
        with ThreadPoolExecutor(max_workers=workers) as executor:
            futures = {executor.submit(run_one, item): item for item in failed_items}
            for fut in as_completed(futures):
                result = fut.result()
                with REMOTE_BATCH_TASKS_LOCK:
                    task["completed"] += 1
                    if result.get("cancelled"):
                        pass
                    elif result.get("success"):
                        task["successCount"] += 1
                    else:
                        task["failCount"] += 1
                    task["progress"] = int((task["completed"] / max(task.get("total") or 1, 1)) * 100)
                persist_batch_tasks()
        with REMOTE_BATCH_TASKS_LOCK:
            task["status"] = "cancelled" if task.get("cancelRequested") else "finished"
            task["endedAt"] = now_iso()
        persist_batch_tasks()

    threading.Thread(target=run_retry_batch, daemon=True).start()
    return ok({"taskId": task_id}, "失败项已在原任务中重试")
