const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const dataDir = path.resolve(__dirname, "../../data");
const dbFile = path.join(dataDir, "app.db");

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbFile);
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS repositories (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv_store (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operation_logs (
  operation_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  data TEXT NOT NULL
);
`);

function parseJsonSafe(text, fallback) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return fallback;
  }
}

function migrateLegacyJsonIfNeeded() {
  const repoCount = db.prepare("SELECT COUNT(1) AS c FROM repositories").get().c;
  const settingsCount = db.prepare("SELECT COUNT(1) AS c FROM kv_store WHERE key = 'settings'").get().c;
  const logsCount = db.prepare("SELECT COUNT(1) AS c FROM operation_logs").get().c;

  const legacyReposFile = path.join(dataDir, "repositories.json");
  const legacySettingsFile = path.join(dataDir, "settings.json");
  const legacyLogsFile = path.join(dataDir, "operation-logs.json");

  if (repoCount === 0 && fs.existsSync(legacyReposFile)) {
    const repos = parseJsonSafe(fs.readFileSync(legacyReposFile, "utf-8"), []);
    if (Array.isArray(repos) && repos.length) {
      const insertRepo = db.prepare(
        "INSERT OR REPLACE INTO repositories (id, data, updated_at) VALUES (?, ?, ?)",
      );
      const tx = db.transaction((items) => {
        for (const item of items) {
          if (!item?.id) continue;
          insertRepo.run(item.id, JSON.stringify(item), new Date().toISOString());
        }
      });
      tx(repos);
    }
  }

  if (settingsCount === 0 && fs.existsSync(legacySettingsFile)) {
    const settings = parseJsonSafe(fs.readFileSync(legacySettingsFile, "utf-8"), null);
    if (settings && typeof settings === "object") {
      db.prepare("INSERT OR REPLACE INTO kv_store (key, data, updated_at) VALUES (?, ?, ?)")
        .run("settings", JSON.stringify(settings), new Date().toISOString());
    }
  }

  if (logsCount === 0 && fs.existsSync(legacyLogsFile)) {
    const logs = parseJsonSafe(fs.readFileSync(legacyLogsFile, "utf-8"), []);
    if (Array.isArray(logs) && logs.length) {
      const insertLog = db.prepare(
        "INSERT OR REPLACE INTO operation_logs (operation_id, started_at, data) VALUES (?, ?, ?)",
      );
      const tx = db.transaction((items) => {
        for (const item of items) {
          if (!item?.operationId) continue;
          insertLog.run(item.operationId, item.startedAt || new Date().toISOString(), JSON.stringify(item));
        }
      });
      tx(logs);
    }
  }
}

migrateLegacyJsonIfNeeded();

module.exports = {
  db,
};
