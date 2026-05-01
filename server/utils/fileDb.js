const { db } = require("./sqlite");

function readRepositories() {
  const rows = db
    .prepare("SELECT data FROM repositories ORDER BY updated_at DESC")
    .all();
  return rows
    .map((row) => {
      try {
        return JSON.parse(row.data);
      } catch (error) {
        return null;
      }
    })
    .filter(Boolean);
}

function writeRepositories(repositories) {
  const now = new Date().toISOString();
  const clearStmt = db.prepare("DELETE FROM repositories");
  const insertStmt = db.prepare(
    "INSERT OR REPLACE INTO repositories (id, data, updated_at) VALUES (?, ?, ?)",
  );
  const tx = db.transaction((items) => {
    clearStmt.run();
    for (const item of items || []) {
      if (!item?.id) continue;
      insertStmt.run(item.id, JSON.stringify(item), now);
    }
  });
  tx(Array.isArray(repositories) ? repositories : []);
}

function readSettings() {
  const row = db.prepare("SELECT data FROM kv_store WHERE key = 'settings'").get();
  if (!row) {
    return {
      autoPullEnabled: false,
      intervalMinutes: 60,
      lastRunAt: null,
      lastRunSummary: null,
      runHistory: [],
    };
  }
  try {
    const parsed = JSON.parse(row.data);
    return {
      autoPullEnabled: Boolean(parsed.autoPullEnabled),
      intervalMinutes: Math.max(Number(parsed.intervalMinutes || 60), 1),
      lastRunAt: parsed.lastRunAt || null,
      lastRunSummary: parsed.lastRunSummary || null,
      runHistory: Array.isArray(parsed.runHistory) ? parsed.runHistory : [],
    };
  } catch (error) {
    return {
      autoPullEnabled: false,
      intervalMinutes: 60,
      lastRunAt: null,
      lastRunSummary: null,
      runHistory: [],
    };
  }
}

function writeSettings(settings) {
  db.prepare("INSERT OR REPLACE INTO kv_store (key, data, updated_at) VALUES (?, ?, ?)")
    .run("settings", JSON.stringify(settings || {}), new Date().toISOString());
}

module.exports = {
  readRepositories,
  writeRepositories,
  readSettings,
  writeSettings,
};
