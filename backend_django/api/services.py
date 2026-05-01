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


def pull_repo(local_path: str):
    subprocess.check_output(["git", "pull"], cwd=local_path, stderr=subprocess.STDOUT)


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


def execute_auto_pull():
    started = now_iso()
    repos = read_repositories()
    now_dt = datetime.now(timezone.utc)
    results = []
    for repo in repos:
        schedule = normalize_schedule(repo.get("schedule"))
        if not _should_run_schedule(schedule, now_dt):
            continue
        step, error, finalize = operation_logger(
            "repo-auto-schedule-run",
            repo_id=repo.get("id"),
            repo_name=repo.get("name"),
            target=repo.get("remoteUrl"),
        )
        try:
            step("开始执行自动更新", {"repoId": repo.get("id"), "repoName": repo.get("name")})
            step("执行命令", {"command": "git pull", "cwd": repo["localPath"]})
            pull_repo(repo["localPath"])
            step("开始扫描仓库", {"command": "scan_repository(localPath, remoteUrl)"})
            scanned = scan_repository(repo["localPath"], repo.get("remoteUrl"))
            at = now_iso()
            updated = {
                **repo,
                **scanned,
                "schedule": normalize_schedule(
                    {
                        **schedule,
                        "lastRunAt": at,
                        "lastResult": {"success": True, "message": "定时更新成功", "at": at},
                    }
                ),
                "lastScannedAt": at,
            }
            upsert_repository(updated)
            results.append({"id": repo["id"], "name": repo.get("name"), "success": True})
            step("自动更新完成", {"updatedAt": at, "success": True})
            finalize("success")
        except Exception as e:
            at = now_iso()
            failed = {
                **repo,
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
