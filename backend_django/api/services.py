import os
import shutil
import subprocess
import uuid
from calendar import monthrange
from datetime import datetime, time, timedelta, timezone
from pathlib import Path

from .scanner import scan_repository
from .storage import (
    append_log,
    read_repositories,
    read_settings,
    upsert_repository,
    write_settings,
)
from .git_ops import inspect_git_status, smart_update_repo


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_schedule(schedule):
    source = schedule or {}
    mode = str(source.get("mode") or "interval")
    if mode not in ["interval", "daily", "weekly", "monthly", "every_days", "once"]:
        mode = "interval"
    time_of_day = str(source.get("timeOfDay") or "09:00")
    if len(time_of_day) != 5 or time_of_day[2] != ":":
        time_of_day = "09:00"
    return {
        "enabled": bool(source.get("enabled")),
        "mode": mode,
        "intervalMinutes": max(int(source.get("intervalMinutes") or 60), 1),
        "timeOfDay": time_of_day,
        "weekday": min(max(int(source.get("weekday") if source.get("weekday") is not None else 0), 0), 6),
        "dayOfMonth": min(max(int(source.get("dayOfMonth") if source.get("dayOfMonth") is not None else 1), 1), 31),
        "everyDays": max(int(source.get("everyDays") or 1), 1),
        "onceAt": source.get("onceAt"),
        "startDate": source.get("startDate"),
        "lastRunAt": source.get("lastRunAt"),
        "lastResult": source.get("lastResult"),
    }


def _parse_iso(dt_text):
    if not dt_text:
        return None
    try:
        return datetime.fromisoformat(str(dt_text).replace("Z", "+00:00"))
    except Exception:
        return None


def _time_from_hhmm(hhmm: str) -> time:
    try:
        parts = hhmm.split(":")
        return time(hour=int(parts[0]), minute=int(parts[1]), tzinfo=timezone.utc)
    except Exception:
        return time(hour=9, minute=0, tzinfo=timezone.utc)


def _should_run_schedule(schedule: dict, now_dt: datetime) -> bool:
    if not schedule.get("enabled"):
        return False
    mode = schedule.get("mode") or "interval"
    last_run = _parse_iso(schedule.get("lastRunAt"))

    if mode == "interval":
        if not last_run:
            return True
        return (now_dt - last_run).total_seconds() >= schedule["intervalMinutes"] * 60

    if mode == "once":
        once_at = _parse_iso(schedule.get("onceAt"))
        if not once_at:
            return False
        if now_dt < once_at:
            return False
        if not last_run:
            return True
        return last_run < once_at

    schedule_time = _time_from_hhmm(schedule.get("timeOfDay") or "09:00")

    if mode == "daily":
        target = now_dt.astimezone(timezone.utc).replace(
            hour=schedule_time.hour,
            minute=schedule_time.minute,
            second=0,
            microsecond=0,
        )
        if now_dt < target:
            return False
        return (not last_run) or last_run < target

    if mode == "weekly":
        weekday = schedule.get("weekday", 0)
        today = now_dt.astimezone(timezone.utc)
        days_diff = (today.weekday() - weekday) % 7
        target_date = (today - timedelta(days=days_diff)).date()
        target = datetime.combine(target_date, schedule_time).replace(tzinfo=timezone.utc)
        if now_dt < target:
            return False
        return (not last_run) or last_run < target

    if mode == "monthly":
        today = now_dt.astimezone(timezone.utc)
        day = min(schedule.get("dayOfMonth", 1), monthrange(today.year, today.month)[1])
        target = today.replace(day=day, hour=schedule_time.hour, minute=schedule_time.minute, second=0, microsecond=0)
        if now_dt < target:
            return False
        return (not last_run) or last_run < target

    if mode == "every_days":
        start = _parse_iso(schedule.get("startDate")) or now_dt
        elapsed_days = int((now_dt - start).total_seconds() // 86400)
        if elapsed_days < 0:
            return False
        if elapsed_days % schedule.get("everyDays", 1) != 0:
            return False
        target = now_dt.astimezone(timezone.utc).replace(
            hour=schedule_time.hour,
            minute=schedule_time.minute,
            second=0,
            microsecond=0,
        )
        if now_dt < target:
            return False
        return (not last_run) or last_run < target

    return False


def normalize_remote_url(url):
    return str(url or "").strip().removesuffix(".git").lower()


def pull_repo(local_path: str, strategy=None, allow_stash=None, skip_if_dirty=None):
    settings = read_settings()
    result = smart_update_repo(
        local_path,
        strategy=strategy or settings.get("updateStrategy") or "ff-only",
        allow_stash=settings.get("allowStash") if allow_stash is None else bool(allow_stash),
        skip_if_dirty=settings.get("skipIfDirty", True) if skip_if_dirty is None else bool(skip_if_dirty),
    )
    if not result.get("success"):
        raise Exception(result.get("message") or "更新失败")
    return result


def operation_logger(type_name: str, repo_id=None, repo_name=None, target=None):
    op_id = str(uuid.uuid4())
    started = now_iso()
    steps = []
    state = {"status": "running", "errorMessage": None}

    def step(message, detail=None):
        steps.append({"at": now_iso(), "level": "info", "message": message, "detail": detail})

    def error(message, detail=None):
        steps.append({"at": now_iso(), "level": "error", "message": message, "detail": detail})
        state["status"] = "failed"
        state["errorMessage"] = message

    def finalize(final_status="success"):
        if state["status"] != "failed":
            state["status"] = final_status
        append_log(
            {
                "operationId": op_id,
                "type": type_name,
                "repoId": repo_id,
                "repoName": repo_name,
                "target": target,
                "startedAt": started,
                "endedAt": now_iso(),
                "status": state["status"],
                "errorMessage": state["errorMessage"],
                "steps": steps,
            }
        )

    return step, error, finalize


def _apply_update_result(repo, result, success_message="更新成功"):
    at = now_iso()
    scanned = {}
    try:
        scanned = scan_repository(repo["localPath"], repo.get("remoteUrl"))
    except Exception:
        scanned = {}
    git_status = result.get("status") or inspect_git_status(repo["localPath"])
    schedule = normalize_schedule(repo.get("schedule") or {})
    updated = {
        **repo,
        **scanned,
        "gitStatus": git_status,
        "favorite": bool(repo.get("favorite")),
        "owner": repo.get("owner") or "",
        "pinned": bool(repo.get("pinned")),
        "schedule": normalize_schedule(
            {
                **schedule,
                "lastRunAt": at,
                "lastResult": {
                    "success": bool(result.get("success")),
                    "message": result.get("message") or success_message,
                    "at": at,
                    "errorClass": result.get("errorClass"),
                    "impact": result.get("impact"),
                    "strategy": result.get("strategy"),
                },
            }
        ),
        "lastScannedAt": at,
    }
    upsert_repository(updated)
    return updated


def execute_auto_pull(only_due=True, record_history=True):
    started = now_iso()
    repos = read_repositories()
    now_dt = datetime.now(timezone.utc)
    results = []
    for repo in repos:
        schedule = normalize_schedule(repo.get("schedule"))
        if only_due and not _should_run_schedule(schedule, now_dt):
            continue
        if not only_due and not schedule.get("enabled"):
            continue
        step, error, finalize = operation_logger(
            "repo-auto-schedule-run",
            repo_id=repo.get("id"),
            repo_name=repo.get("name"),
            target=repo.get("remoteUrl"),
        )
        try:
            step("开始执行自动更新", {"repoId": repo.get("id"), "repoName": repo.get("name")})
            step("执行智能更新", {"cwd": repo["localPath"]})
            result = pull_repo(repo["localPath"])
            updated = _apply_update_result(repo, result, "定时更新成功")
            results.append(
                {
                    "id": repo["id"],
                    "name": repo.get("name"),
                    "success": True,
                    "message": result.get("message"),
                    "errorClass": None,
                    "impact": result.get("impact"),
                }
            )
            step("自动更新完成", {"updatedAt": updated.get("lastScannedAt"), "success": True})
            finalize("success")
        except Exception as e:
            at = now_iso()
            failed = {
                **repo,
                "gitStatus": inspect_git_status(repo.get("localPath") or ""),
                "schedule": normalize_schedule(
                    {
                        **schedule,
                        "lastRunAt": at,
                        "lastResult": {"success": False, "message": str(e), "at": at},
                    }
                ),
            }
            upsert_repository(failed)
            results.append({"id": repo["id"], "name": repo.get("name"), "success": False, "message": str(e)})
            error("自动更新失败", {"reason": str(e)})
            finalize("failed")
    summary = {
        "startedAt": started,
        "finishedAt": now_iso(),
        "total": len(results),
        "successCount": len([r for r in results if r["success"]]),
        "failCount": len([r for r in results if not r["success"]]),
        "results": results,
        "mode": "per-repo-schedule",
    }
    if record_history and results:
        settings = read_settings()
        write_settings(
            {
                **settings,
                "lastRunAt": now_iso(),
                "lastRunSummary": summary,
                "runHistory": [summary, *(settings.get("runHistory") or [])][:20],
            }
        )
    return summary


def execute_global_interval_pull():
    """Pull all repositories when global autoPullEnabled interval fires."""
    started = now_iso()
    repos = read_repositories()
    results = []
    for repo in repos:
        step, error, finalize = operation_logger(
            "repo-global-interval-run",
            repo_id=repo.get("id"),
            repo_name=repo.get("name"),
            target=repo.get("remoteUrl"),
        )
        try:
            step("全局间隔更新开始", {"repoId": repo.get("id")})
            result = pull_repo(repo["localPath"])
            _apply_update_result(repo, result, "全局定时更新成功")
            results.append({"id": repo["id"], "name": repo.get("name"), "success": True, "message": result.get("message")})
            finalize("success")
        except Exception as e:
            at = now_iso()
            schedule = normalize_schedule(repo.get("schedule"))
            failed = {
                **repo,
                "gitStatus": inspect_git_status(repo.get("localPath") or ""),
                "schedule": normalize_schedule(
                    {
                        **schedule,
                        "lastRunAt": at,
                        "lastResult": {"success": False, "message": str(e), "at": at},
                    }
                ),
            }
            upsert_repository(failed)
            results.append({"id": repo["id"], "name": repo.get("name"), "success": False, "message": str(e)})
            error("全局间隔更新失败", {"reason": str(e)})
            finalize("failed")
    summary = {
        "startedAt": started,
        "finishedAt": now_iso(),
        "total": len(results),
        "successCount": len([r for r in results if r["success"]]),
        "failCount": len([r for r in results if not r["success"]]),
        "results": results,
        "mode": "global-interval",
    }
    settings = read_settings()
    write_settings(
        {
            **settings,
            "lastRunAt": now_iso(),
            "lastRunSummary": summary,
            "runHistory": [summary, *(settings.get("runHistory") or [])][:20],
        }
    )
    return summary


def build_tree(target_path: str, level=0, max_level=3):
    if level > max_level:
        return []
    out = []
    for name in os.listdir(target_path):
        if name == ".git":
            continue
        full = os.path.join(target_path, name)
        item = {"name": name, "type": "directory" if os.path.isdir(full) else "file"}
        if os.path.isdir(full):
            item["children"] = build_tree(full, level + 1, max_level)
        out.append(item)
    return out


def remove_repo_files(local_path: str):
    if os.path.exists(local_path):
        shutil.rmtree(local_path, ignore_errors=True)


def ensure_git_repo(local_path: str):
    p = str(Path(local_path).resolve())
    if not os.path.exists(p):
        raise Exception(f"本地路径不存在：{p}")
    if not os.path.isdir(p):
        raise Exception("该路径不是文件夹")
    try:
        out = subprocess.check_output(["git", "rev-parse", "--is-inside-work-tree"], cwd=p, stderr=subprocess.STDOUT)
        if out.decode().strip() == "true":
            return p
    except Exception:
        pass
    if os.path.exists(os.path.join(p, ".git")):
        return p
    raise Exception(f"不是一个有效的 Git 仓库，仓库路径：{p}")


SKIP_DIR_NAMES = {
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "env",
    ".git",
    ".hg",
    ".svn",
    ".idea",
    ".vscode",
    "dist",
    "build",
    "target",
    "vendor",
    "coverage",
    ".next",
    ".nuxt",
    ".cache",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
    "Pods",
    "DerivedData",
}


def is_git_repo_dir(path: str) -> bool:
    git_meta = os.path.join(path, ".git")
    return os.path.isdir(git_meta) or os.path.isfile(git_meta)


def get_repo_remote_url(local_path: str):
    try:
        out = subprocess.check_output(
            ["git", "remote", "get-url", "origin"],
            cwd=local_path,
            stderr=subprocess.DEVNULL,
            timeout=3,
        )
        return out.decode().strip() or None
    except Exception:
        return None


def discover_git_repos(root_path: str, max_depth: int = 6, should_cancel=None, on_progress=None):
    """Recursively find Git repositories under root_path.

    When a Git repo is found, do not descend into it.
    """
    root = str(Path(root_path).resolve())
    if not os.path.exists(root):
        raise Exception(f"路径不存在：{root}")
    if not os.path.isdir(root):
        raise Exception("该路径不是文件夹")

    found = []
    scanned_dirs = 0
    max_depth = max(1, min(int(max_depth or 6), 12))

    stack = [(root, 0)]
    while stack:
        if should_cancel and should_cancel():
            break
        current, depth = stack.pop()
        scanned_dirs += 1
        if on_progress and scanned_dirs % 20 == 0:
            on_progress(scanned_dirs, len(found))

        try:
            if is_git_repo_dir(current):
                remote_url = get_repo_remote_url(current)
                found.append(
                    {
                        "localPath": current,
                        "name": os.path.basename(current) or current,
                        "remoteUrl": remote_url,
                    }
                )
                continue
        except Exception:
            pass

        if depth >= max_depth:
            continue

        try:
            entries = list(os.scandir(current))
        except (PermissionError, FileNotFoundError, OSError):
            continue

        for entry in entries:
            try:
                if not entry.is_dir(follow_symlinks=False):
                    continue
                name = entry.name
                if name in SKIP_DIR_NAMES or (name.startswith(".") and name != "."):
                    continue
                stack.append((entry.path, depth + 1))
            except (PermissionError, FileNotFoundError, OSError):
                continue

    if on_progress:
        on_progress(scanned_dirs, len(found))

    found.sort(key=lambda x: x["localPath"].lower())
    return {"rootPath": root, "scannedDirs": scanned_dirs, "items": found}
