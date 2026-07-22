import json
import os
import re
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

LICENSE_RULES = {
    "MIT": {"riskLevel": "low", "riskNote": "MIT 协议，可自由使用、修改、商用和闭源分发"},
    "Apache-2.0": {"riskLevel": "low", "riskNote": "Apache 2.0 协议，可商用，需保留版权与许可声明"},
    "GPL-3.0": {"riskLevel": "medium", "riskNote": "GPL 3.0 协议，衍生作品需同协议开源"},
    "GPL-2.0": {"riskLevel": "medium", "riskNote": "GPL 2.0 协议，衍生作品需同协议开源"},
    "AGPL-3.0": {"riskLevel": "high", "riskNote": "AGPL 3.0 网络服务场景风险高"},
    "Unknown": {"riskLevel": "medium", "riskNote": "检测到 LICENSE，但无法自动识别协议，请人工确认"},
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def run_git(base_dir: str, *args: str) -> str:
    out = subprocess.check_output(["git", *args], cwd=base_dir, stderr=subprocess.STDOUT)
    return out.decode("utf-8", errors="ignore").strip()


def scan_size(local_path: str) -> dict:
    total = 0
    files = 0
    for root, dirs, names in os.walk(local_path):
        if ".git" in dirs:
            dirs.remove(".git")
        for name in names:
            p = os.path.join(root, name)
            try:
                total += os.path.getsize(p)
                files += 1
            except OSError:
                continue
    return {"totalSizeMB": round(total / 1024 / 1024, 2), "fileCount": files}


def detect_language(local_path: str) -> str:
    mapping = {
        ".js": "JavaScript",
        ".jsx": "JavaScript",
        ".ts": "TypeScript",
        ".tsx": "TypeScript",
        ".py": "Python",
        ".go": "Go",
        ".rs": "Rust",
        ".java": "Java",
    }
    c = Counter()
    for root, dirs, names in os.walk(local_path):
        if ".git" in dirs:
            dirs.remove(".git")
        for name in names:
            ext = Path(name).suffix.lower()
            if ext:
                c[ext] += 1
    if not c:
        return "未知"
    return mapping.get(c.most_common(1)[0][0], "未知")


def strip_markdown(text: str) -> str:
    text = re.sub(r"```[\s\S]*?```", "", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"!\[.*?\]\(.*?\)", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"^[#>*\-\s]+", "", text, flags=re.M)
    return text.replace("\r", "").strip()


def readme_summary(local_path: str):
    for name in ["README.md", "README.txt", "README"]:
        p = os.path.join(local_path, name)
        if os.path.exists(p):
            text = strip_markdown(Path(p).read_text(encoding="utf-8", errors="ignore"))
            for para in text.split("\n\n"):
                para = para.strip()
                if para:
                    return para[:200]
    pkg = os.path.join(local_path, "package.json")
    if os.path.exists(pkg):
        try:
            return json.loads(Path(pkg).read_text(encoding="utf-8")).get("description")
        except Exception:
            return None
    return None


def detect_license(local_path: str) -> dict:
    found = None
    for name in ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"]:
        p = os.path.join(local_path, name)
        if os.path.exists(p):
            found = p
            break
    if not found:
        return {
            "hasLicense": False,
            "licenseFile": None,
            "licenseType": None,
            "riskLevel": "high",
            "riskNote": "未找到 LICENSE 文件，默认保留所有权利，存在法律风险",
            "licenseText": None,
        }
    text = Path(found).read_text(encoding="utf-8", errors="ignore")
    lower = text.lower()
    if "mit license" in lower:
        lt = "MIT"
    elif "apache license" in lower and "version 2.0" in lower:
        lt = "Apache-2.0"
    elif "gnu affero" in lower:
        lt = "AGPL-3.0"
    elif "gnu general public license" in lower and "version 3" in lower:
        lt = "GPL-3.0"
    elif "gnu general public license" in lower and "version 2" in lower:
        lt = "GPL-2.0"
    else:
        lt = "Unknown"
    rules = LICENSE_RULES.get(lt, LICENSE_RULES["Unknown"])
    return {
        "hasLicense": True,
        "licenseFile": os.path.basename(found),
        "licenseType": lt,
        "spdxId": lt,
        "riskLevel": rules["riskLevel"],
        "riskNote": rules["riskNote"],
        "licenseText": text,
    }


def analyze_project(local_path: str) -> dict:
    info = {
        "projectType": "未知",
        "framework": "未知",
        "mainDeps": [],
        "hasPackageJson": False,
        "hasDockerfile": os.path.exists(os.path.join(local_path, "Dockerfile")),
        "hasCI": os.path.exists(os.path.join(local_path, ".github")),
        "entryFile": None,
    }
    pkg = os.path.join(local_path, "package.json")
    if os.path.exists(pkg):
        info["hasPackageJson"] = True
        data = json.loads(Path(pkg).read_text(encoding="utf-8", errors="ignore"))
        deps = {**data.get("dependencies", {}), **data.get("devDependencies", {})}
        keys = list(deps.keys())
        info["mainDeps"] = keys[:15]
        if "react" in deps:
            info["projectType"] = "前端应用"
            info["framework"] = "React"
        elif "express" in deps:
            info["projectType"] = "后端服务"
            info["framework"] = "Express"
        else:
            info["projectType"] = "Node.js 项目"
            info["framework"] = "Node.js"
        info["entryFile"] = data.get("main", "index.js")
    return info


def analyze_activity(git_info: dict) -> dict:
    latest = git_info.get("latestCommit") if git_info else None
    if not latest or not latest.get("date"):
        return {"lastCommitDaysAgo": None, "commitFrequency": "未知", "status": "unknown"}
    dt = datetime.fromisoformat(latest["date"].replace("Z", "+00:00"))
    days = int((datetime.now(timezone.utc) - dt).total_seconds() // 86400)
    if days <= 3:
        return {"lastCommitDaysAgo": days, "commitFrequency": "非常活跃", "status": "active"}
    if days <= 14:
        return {"lastCommitDaysAgo": days, "commitFrequency": "活跃", "status": "active"}
    if days <= 60:
        return {"lastCommitDaysAgo": days, "commitFrequency": "一般", "status": "moderate"}
    if days <= 180:
        return {"lastCommitDaysAgo": days, "commitFrequency": "不活跃", "status": "inactive"}
    return {"lastCommitDaysAgo": days, "commitFrequency": "停滞", "status": "dead"}


def scan_repository(local_path: str, remote_url=None) -> dict:
    absolute = str(Path(local_path).resolve())
    if not os.path.exists(absolute):
        raise Exception("本地路径不存在")
    name = os.path.basename(absolute)
    git_info = {"currentBranch": "unknown", "latestCommit": None, "branchCount": 0, "totalCommits": 0}
    final_remote = remote_url
    try:
        branch = run_git(absolute, "rev-parse", "--abbrev-ref", "HEAD")
        latest_hash = run_git(absolute, "log", "-1", "--pretty=%H")
        latest_msg = run_git(absolute, "log", "-1", "--pretty=%s")
        latest_author = run_git(absolute, "log", "-1", "--pretty=%an")
        latest_date = run_git(absolute, "log", "-1", "--pretty=%cI")
        branches = run_git(absolute, "branch", "--format=%(refname:short)").splitlines()
        total_commits = run_git(absolute, "rev-list", "--count", "HEAD")
        git_info = {
            "currentBranch": branch or "unknown",
            "latestCommit": {
                "hash": latest_hash,
                "message": latest_msg,
                "author": latest_author,
                "author_name": latest_author,
                "date": latest_date,
            },
            "branchCount": len([x for x in branches if x.strip()]),
            "totalCommits": int(total_commits or "0"),
        }
        if not final_remote:
            try:
                final_remote = run_git(absolute, "remote", "get-url", "origin")
            except Exception:
                final_remote = None
    except Exception:
        pass

    result = {
        "name": name,
        "localPath": absolute,
        "remoteUrl": final_remote,
        "language": detect_language(absolute),
        "addedAt": now_iso(),
        "lastScannedAt": now_iso(),
        "gitInfo": git_info,
        "sizeInfo": scan_size(absolute),
        "readmeSummary": readme_summary(absolute),
    }
    result["hasReadme"] = bool(result["readmeSummary"])
    result["licenseInfo"] = detect_license(absolute)
    result["projectInfo"] = analyze_project(absolute)
    result["activityInfo"] = analyze_activity(git_info)
    try:
        from .git_ops import inspect_git_status

        result["gitStatus"] = inspect_git_status(absolute)
    except Exception:
        result["gitStatus"] = {"syncState": "unknown", "healthLevel": "unknown"}
    return result
