import os
import re
import subprocess
from pathlib import Path


def _run_git(cwd, args, timeout=20, check=True):
    try:
        out = subprocess.check_output(
            ["git", *args],
            cwd=cwd,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        )
        return out.decode("utf-8", errors="ignore").strip(), None
    except subprocess.CalledProcessError as e:
        text = e.output.decode("utf-8", errors="ignore").strip() if e.output else str(e)
        if check:
            return "", text
        return text, text
    except Exception as e:
        return "", str(e)


def classify_git_error(message: str) -> str:
    text = (message or "").lower()
    if any(x in text for x in ["conflict", "merge conflict", "fixing merge", "需要合并", "冲突"]):
        return "conflict"
    if any(x in text for x in ["permission denied", "authentication", "403", "401", "could not read", "denied", "认证", "权限"]):
        return "auth"
    if any(x in text for x in ["could not resolve", "failed to connect", "timed out", "network", "unable to access", "网络"]):
        return "network"
    if any(x in text for x in ["no space", "disk", "磁盘", "enospc"]):
        return "disk"
    if any(x in text for x in ["not a git repository", "不是.*git", "损坏", "corrupt"]):
        return "corrupt"
    if any(x in text for x in ["diverged", "non-fast-forward", "拒绝", "rejected"]):
        return "diverged"
    return "unknown"


def inspect_git_status(local_path: str) -> dict:
    absolute = str(Path(local_path).resolve())
    result = {
        "pathExists": os.path.exists(absolute),
        "isDirectory": os.path.isdir(absolute) if os.path.exists(absolute) else False,
        "isGitRepo": False,
        "broken": False,
        "brokenReason": "",
        "dirty": False,
        "clean": True,
        "ahead": 0,
        "behind": 0,
        "diverged": False,
        "syncState": "unknown",
        "currentBranch": "unknown",
        "upstream": None,
        "remotes": [],
        "hasLfs": False,
        "hasSubmodules": False,
        "stashCount": 0,
        "changedFiles": 0,
        "remoteReachable": None,
        "healthScore": 0,
        "healthLevel": "unknown",
        "notes": [],
    }
    if not result["pathExists"]:
        result["broken"] = True
        result["brokenReason"] = "本地路径不存在"
        result["syncState"] = "missing"
        result["healthLevel"] = "critical"
        result["notes"].append("路径丢失")
        return result
    if not result["isDirectory"]:
        result["broken"] = True
        result["brokenReason"] = "路径不是文件夹"
        result["syncState"] = "broken"
        result["healthLevel"] = "critical"
        return result

    git_meta = os.path.join(absolute, ".git")
    if not (os.path.isdir(git_meta) or os.path.isfile(git_meta)):
        result["broken"] = True
        result["brokenReason"] = "不是有效 Git 仓库"
        result["syncState"] = "broken"
        result["healthLevel"] = "critical"
        return result

    result["isGitRepo"] = True
    branch, err = _run_git(absolute, ["rev-parse", "--abbrev-ref", "HEAD"])
    if err and not branch:
        result["broken"] = True
        result["brokenReason"] = err or "无法读取分支"
        result["syncState"] = "broken"
        result["healthLevel"] = "critical"
        return result
    result["currentBranch"] = branch or "unknown"

    status_out, _ = _run_git(absolute, ["status", "--porcelain"], check=False)
    changed = [line for line in (status_out or "").splitlines() if line.strip()]
    result["changedFiles"] = len(changed)
    result["dirty"] = bool(changed)
    result["clean"] = not result["dirty"]

    upstream, _ = _run_git(absolute, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], check=False)
    if upstream and "fatal" not in upstream.lower():
        result["upstream"] = upstream
        counts, _ = _run_git(absolute, ["rev-list", "--left-right", "--count", "HEAD...@{u}"], check=False)
        if counts and re.match(r"^\d+\s+\d+$", counts):
            ahead_s, behind_s = counts.split()
            result["ahead"] = int(ahead_s)
            result["behind"] = int(behind_s)
            result["diverged"] = result["ahead"] > 0 and result["behind"] > 0

    if result["dirty"]:
        result["syncState"] = "dirty"
    elif result["diverged"]:
        result["syncState"] = "diverged"
    elif result["behind"] > 0 and result["ahead"] == 0:
        result["syncState"] = "behind"
    elif result["ahead"] > 0 and result["behind"] == 0:
        result["syncState"] = "ahead"
    elif result["upstream"]:
        result["syncState"] = "synced"
    else:
        result["syncState"] = "no-upstream"

    remotes_out, _ = _run_git(absolute, ["remote", "-v"], check=False)
    remotes = {}
    for line in (remotes_out or "").splitlines():
        parts = line.split()
        if len(parts) >= 2:
            name, url = parts[0], parts[1]
            remotes.setdefault(name, {"name": name, "fetchUrl": None, "pushUrl": None})
            if "(push)" in line:
                remotes[name]["pushUrl"] = url
            else:
                remotes[name]["fetchUrl"] = url
    result["remotes"] = list(remotes.values())

    stash_out, _ = _run_git(absolute, ["stash", "list"], check=False)
    result["stashCount"] = len([x for x in (stash_out or "").splitlines() if x.strip()])

    result["hasLfs"] = os.path.isfile(os.path.join(absolute, ".gitattributes")) and "filter=lfs" in Path(
        os.path.join(absolute, ".gitattributes")
    ).read_text(encoding="utf-8", errors="ignore") if os.path.isfile(os.path.join(absolute, ".gitattributes")) else False
    result["hasSubmodules"] = os.path.isfile(os.path.join(absolute, ".gitmodules"))

    score = 100
    if result["broken"]:
        score = 10
    else:
        if result["dirty"]:
            score -= 20
            result["notes"].append("工作区有未提交变更")
        if result["behind"] > 0:
            score -= min(30, result["behind"] * 2)
            result["notes"].append(f"落后远程 {result['behind']} 个提交")
        if result["diverged"]:
            score -= 25
            result["notes"].append("与远程分叉")
        if not result["upstream"]:
            score -= 10
            result["notes"].append("未设置上游分支")
        if result["hasSubmodules"]:
            result["notes"].append("包含 submodule")
        if result["hasLfs"]:
            result["notes"].append("可能使用 Git LFS")
    result["healthScore"] = max(0, min(100, score))
    if result["healthScore"] >= 80:
        result["healthLevel"] = "good"
    elif result["healthScore"] >= 50:
        result["healthLevel"] = "warn"
    else:
        result["healthLevel"] = "critical"
    return result


def check_remote_reachability(local_path: str, remote="origin", timeout=12) -> dict:
    absolute = str(Path(local_path).resolve())
    out, err = _run_git(absolute, ["ls-remote", "--heads", remote], timeout=timeout, check=False)
    ok = bool(out) and not (err and "fatal" in err.lower())
    # When check=False and success, err may be None; when fail, out may contain error text
    if err and any(x in err.lower() for x in ["fatal", "error", "denied", "could not"]):
        ok = False
    if out and "fatal:" in out.lower():
        ok = False
        err = out
    return {
        "remote": remote,
        "reachable": ok,
        "message": "远程可达" if ok else (err or out or "远程不可达"),
        "errorClass": None if ok else classify_git_error(err or out or ""),
    }


def read_gitignore(local_path: str) -> str:
    path = Path(local_path) / ".gitignore"
    if not path.exists():
        return ""
    return path.read_text(encoding="utf-8", errors="ignore")


def get_working_tree_summary(local_path: str) -> dict:
    absolute = str(Path(local_path).resolve())
    status, _ = _run_git(absolute, ["status", "--short"], check=False)
    diff_stat, _ = _run_git(absolute, ["diff", "--stat"], check=False)
    lines = [x for x in (status or "").splitlines() if x.strip()]
    return {
        "changedFiles": len(lines),
        "statusLines": lines[:200],
        "diffStat": diff_stat or "",
    }


def smart_update_repo(local_path: str, strategy="ff-only", allow_stash=False, skip_if_dirty=True):
    """Update local repo with selectable strategy. Returns dict result."""
    absolute = str(Path(local_path).resolve())
    status = inspect_git_status(absolute)
    if status.get("broken"):
        return {
            "success": False,
            "errorClass": "corrupt",
            "message": status.get("brokenReason") or "仓库不可用",
            "status": status,
            "impact": None,
        }
    if status.get("dirty") and skip_if_dirty and not allow_stash:
        return {
            "success": False,
            "errorClass": "dirty",
            "message": "工作区有未提交变更，已跳过更新（可开启 stash 或关闭脏仓保护）",
            "status": status,
            "impact": None,
        }

    stashed = False
    steps = []
    try:
        if status.get("dirty") and allow_stash:
            _, err = _run_git(absolute, ["stash", "push", "-u", "-m", "huazegitmanager-auto-stash"])
            if err:
                return {
                    "success": False,
                    "errorClass": classify_git_error(err),
                    "message": f"stash 失败：{err}",
                    "status": status,
                    "impact": None,
                }
            stashed = True
            steps.append({"command": "git stash push -u", "ok": True})

        before_hash, _ = _run_git(absolute, ["rev-parse", "HEAD"], check=False)
        _run_git(absolute, ["fetch", "--all", "--prune"], timeout=60)
        steps.append({"command": "git fetch --all --prune", "ok": True})

        strategy = (strategy or "ff-only").lower()
        if strategy == "rebase":
            cmd = ["pull", "--rebase"]
        elif strategy == "merge":
            cmd = ["pull", "--no-rebase"]
        else:
            cmd = ["pull", "--ff-only"]
            strategy = "ff-only"

        _, err = _run_git(absolute, cmd, timeout=120)
        if err:
            if stashed:
                _run_git(absolute, ["stash", "pop"], check=False)
            return {
                "success": False,
                "errorClass": classify_git_error(err),
                "message": err,
                "status": inspect_git_status(absolute),
                "impact": None,
                "strategy": strategy,
                "steps": steps,
            }
        steps.append({"command": " ".join(["git", *cmd]), "ok": True})

        if stashed:
            _, pop_err = _run_git(absolute, ["stash", "pop"], check=False)
            steps.append({"command": "git stash pop", "ok": not bool(pop_err and "conflict" in pop_err.lower())})
            if pop_err and "conflict" in pop_err.lower():
                return {
                    "success": False,
                    "errorClass": "conflict",
                    "message": f"更新成功但 stash pop 冲突：{pop_err}",
                    "status": inspect_git_status(absolute),
                    "impact": None,
                    "strategy": strategy,
                    "steps": steps,
                }

        after_hash, _ = _run_git(absolute, ["rev-parse", "HEAD"], check=False)
        changed = []
        if before_hash and after_hash and before_hash != after_hash:
            log_out, _ = _run_git(absolute, ["log", "--oneline", f"{before_hash}..{after_hash}"], check=False)
            files_out, _ = _run_git(absolute, ["diff", "--name-only", f"{before_hash}..{after_hash}"], check=False)
            changed = [x for x in (files_out or "").splitlines() if x.strip()]
            commits = [x for x in (log_out or "").splitlines() if x.strip()]
        else:
            commits = []
        impact = {
            "beforeHash": before_hash,
            "afterHash": after_hash,
            "commitCount": len(commits),
            "commits": commits[:30],
            "filesChanged": len(changed),
            "files": changed[:100],
        }
        return {
            "success": True,
            "errorClass": None,
            "message": "更新成功" if commits else "已是最新",
            "status": inspect_git_status(absolute),
            "impact": impact,
            "strategy": strategy,
            "steps": steps,
        }
    except Exception as e:
        if stashed:
            _run_git(absolute, ["stash", "pop"], check=False)
        return {
            "success": False,
            "errorClass": classify_git_error(str(e)),
            "message": str(e),
            "status": inspect_git_status(absolute),
            "impact": None,
            "strategy": strategy,
            "steps": steps,
        }


def find_duplicate_repos(repos: list) -> list:
    by_remote = {}
    by_name = {}
    for repo in repos or []:
        rid = repo.get("id")
        name = (repo.get("name") or "").strip().lower()
        remote = (repo.get("remoteUrl") or "").strip().removesuffix(".git").lower()
        path = str(repo.get("localPath") or "")
        if remote:
            by_remote.setdefault(remote, []).append({"id": rid, "name": repo.get("name"), "localPath": path})
        if name:
            by_name.setdefault(name, []).append({"id": rid, "name": repo.get("name"), "localPath": path})
    groups = []
    for key, items in by_remote.items():
        if len(items) > 1:
            groups.append({"type": "remoteUrl", "key": key, "items": items})
    for key, items in by_name.items():
        if len(items) > 1:
            groups.append({"type": "name", "key": key, "items": items})
    return groups


def checkout_branch(local_path: str, branch: str, create=False):
    absolute = str(Path(local_path).resolve())
    status = inspect_git_status(absolute)
    if status.get("dirty"):
        return {"success": False, "message": "工作区不干净，禁止切换分支"}
    args = ["checkout", "-b", branch] if create else ["checkout", branch]
    _, err = _run_git(absolute, args)
    if err:
        return {"success": False, "message": err, "errorClass": classify_git_error(err)}
    return {"success": True, "message": f"已切换到分支 {branch}", "status": inspect_git_status(absolute)}
