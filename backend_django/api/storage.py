import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT_DIR / "data"
DB_PATH = DATA_DIR / "app.db"
DB_LOCK = threading.RLock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def conn():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute(
        "CREATE TABLE IF NOT EXISTS repositories (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)"
    )
    c.execute("CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)")
    c.execute(
        "CREATE TABLE IF NOT EXISTS operation_logs (operation_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, data TEXT NOT NULL)"
    )
    c.commit()
    migrate_legacy_json_if_needed(c)
    return c


def _safe_load_json(path: Path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return fallback


def migrate_legacy_json_if_needed(c):
    repo_count = c.execute("SELECT COUNT(1) AS c FROM repositories").fetchone()["c"]
    settings_count = c.execute("SELECT COUNT(1) AS c FROM kv_store WHERE key='settings'").fetchone()["c"]
    logs_count = c.execute("SELECT COUNT(1) AS c FROM operation_logs").fetchone()["c"]

    legacy_repos = DATA_DIR / "repositories.json"
    legacy_settings = DATA_DIR / "settings.json"
    legacy_logs = DATA_DIR / "operation-logs.json"

    if repo_count == 0 and legacy_repos.exists():
        repos = _safe_load_json(legacy_repos, [])
        now = now_iso()
        if isinstance(repos, list):
            for item in repos:
                if not isinstance(item, dict) or not item.get("id"):
                    continue
                c.execute(
                    "INSERT OR REPLACE INTO repositories (id, data, updated_at) VALUES (?, ?, ?)",
                    (item["id"], json.dumps(item, ensure_ascii=False), now),
                )

    if settings_count == 0 and legacy_settings.exists():
        settings = _safe_load_json(legacy_settings, None)
        if isinstance(settings, dict):
            c.execute(
                "INSERT OR REPLACE INTO kv_store (key, data, updated_at) VALUES ('settings', ?, ?)",
                (json.dumps(settings, ensure_ascii=False), now_iso()),
            )

    if logs_count == 0 and legacy_logs.exists():
        logs = _safe_load_json(legacy_logs, [])
        if isinstance(logs, list):
            for item in logs:
                if not isinstance(item, dict) or not item.get("operationId"):
                    continue
                c.execute(
                    "INSERT OR REPLACE INTO operation_logs (operation_id, started_at, data) VALUES (?, ?, ?)",
                    (
                        item["operationId"],
                        item.get("startedAt") or now_iso(),
                        json.dumps(item, ensure_ascii=False),
                    ),
                )
    c.commit()


def read_repositories():
    with DB_LOCK:
        with conn() as c:
            rows = c.execute("SELECT data FROM repositories ORDER BY updated_at DESC").fetchall()
    out = []
    for row in rows:
        try:
            out.append(json.loads(row["data"]))
        except Exception:
            continue
    return out


def write_repositories(repositories):
    with DB_LOCK:
        with conn() as c:
            c.execute("DELETE FROM repositories")
            now = now_iso()
            for item in repositories or []:
                if not item.get("id"):
                    continue
                c.execute(
                    "INSERT OR REPLACE INTO repositories (id, data, updated_at) VALUES (?, ?, ?)",
                    (item["id"], json.dumps(item, ensure_ascii=False), now),
                )
            c.commit()


def get_repository_by_id(repo_id):
    if not repo_id:
        return None
    with DB_LOCK:
        with conn() as c:
            row = c.execute("SELECT data FROM repositories WHERE id = ?", (repo_id,)).fetchone()
    if not row:
        return None
    try:
        return json.loads(row["data"])
    except Exception:
        return None


def upsert_repository(repo):
    if not isinstance(repo, dict) or not repo.get("id"):
        return
    with DB_LOCK:
        with conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO repositories (id, data, updated_at) VALUES (?, ?, ?)",
                (repo["id"], json.dumps(repo, ensure_ascii=False), now_iso()),
            )
            c.commit()


def delete_repository_by_id(repo_id):
    if not repo_id:
        return 0
    with DB_LOCK:
        with conn() as c:
            cur = c.execute("DELETE FROM repositories WHERE id = ?", (repo_id,))
            c.commit()
            return cur.rowcount


def read_settings():
    default = {"autoPullEnabled": False, "intervalMinutes": 60, "lastRunAt": None, "lastRunSummary": None, "runHistory": []}
    with DB_LOCK:
        with conn() as c:
            row = c.execute("SELECT data FROM kv_store WHERE key='settings'").fetchone()
    if not row:
        return default
    try:
        parsed = json.loads(row["data"])
    except Exception:
        return default
    return {
        "autoPullEnabled": bool(parsed.get("autoPullEnabled")),
        "intervalMinutes": max(int(parsed.get("intervalMinutes") or 60), 1),
        "lastRunAt": parsed.get("lastRunAt"),
        "lastRunSummary": parsed.get("lastRunSummary"),
        "runHistory": parsed.get("runHistory") if isinstance(parsed.get("runHistory"), list) else [],
    }


def write_settings(settings):
    with DB_LOCK:
        with conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO kv_store (key, data, updated_at) VALUES ('settings', ?, ?)",
                (json.dumps(settings or {}, ensure_ascii=False), now_iso()),
            )
            c.commit()


def read_kv(key, default=None):
    if not key:
        return default
    with DB_LOCK:
        with conn() as c:
            row = c.execute("SELECT data FROM kv_store WHERE key = ?", (key,)).fetchone()
    if not row:
        return default
    try:
        return json.loads(row["data"])
    except Exception:
        return default


def write_kv(key, value):
    if not key:
        return
    with DB_LOCK:
        with conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO kv_store (key, data, updated_at) VALUES (?, ?, ?)",
                (key, json.dumps(value, ensure_ascii=False), now_iso()),
            )
            c.commit()


def read_logs():
    with DB_LOCK:
        with conn() as c:
            rows = c.execute("SELECT data FROM operation_logs ORDER BY started_at DESC LIMIT 1000").fetchall()
    out = []
    for row in rows:
        try:
            out.append(json.loads(row["data"]))
        except Exception:
            continue
    return out


def append_log(entry):
    with DB_LOCK:
        with conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO operation_logs (operation_id, started_at, data) VALUES (?, ?, ?)",
                (entry["operationId"], entry.get("startedAt") or now_iso(), json.dumps(entry, ensure_ascii=False)),
            )
            c.execute(
                "DELETE FROM operation_logs WHERE operation_id NOT IN (SELECT operation_id FROM operation_logs ORDER BY started_at DESC LIMIT 1000)"
            )
            c.commit()
