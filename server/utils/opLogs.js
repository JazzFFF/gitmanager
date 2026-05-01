const { v4: uuidv4 } = require("uuid");
const { db } = require("./sqlite");

function readLogs() {
  const rows = db
    .prepare("SELECT data FROM operation_logs ORDER BY started_at DESC LIMIT 1000")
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

function appendLog(entry) {
  db.prepare(
    "INSERT OR REPLACE INTO operation_logs (operation_id, started_at, data) VALUES (?, ?, ?)",
  ).run(entry.operationId, entry.startedAt || new Date().toISOString(), JSON.stringify(entry));
  db.prepare(
    `
    DELETE FROM operation_logs
    WHERE operation_id NOT IN (
      SELECT operation_id FROM operation_logs ORDER BY started_at DESC LIMIT 1000
    )
    `,
  ).run();
}

function createOperationLogger({ type, repoId = null, repoName = null, target = null }) {
  const operationId = uuidv4();
  const startedAt = new Date().toISOString();
  const steps = [];
  let status = "running";
  let errorMessage = null;

  function step(message, detail = null) {
    steps.push({
      at: new Date().toISOString(),
      level: "info",
      message,
      detail,
    });
  }

  function error(message, detail = null) {
    steps.push({
      at: new Date().toISOString(),
      level: "error",
      message,
      detail,
    });
    errorMessage = message;
    status = "failed";
  }

  function finalize(finalStatus = "success") {
    if (status !== "failed") status = finalStatus;
    appendLog({
      operationId,
      type,
      repoId,
      repoName,
      target,
      startedAt,
      endedAt: new Date().toISOString(),
      status,
      errorMessage,
      steps,
    });
  }

  return { operationId, step, error, finalize };
}

module.exports = {
  readLogs,
  createOperationLogger,
};
