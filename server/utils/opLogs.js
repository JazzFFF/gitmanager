const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

const logFile = path.resolve(__dirname, "../../data/operation-logs.json");

function ensureLogFile() {
  const dir = path.dirname(logFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, "[]", "utf-8");
}

function readLogs() {
  ensureLogFile();
  try {
    const data = JSON.parse(fs.readFileSync(logFile, "utf-8"));
    return Array.isArray(data) ? data : [];
  } catch (error) {
    return [];
  }
}

function writeLogs(logs) {
  ensureLogFile();
  const temp = `${logFile}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(logs, null, 2), "utf-8");
  fs.renameSync(temp, logFile);
}

function appendLog(entry) {
  const logs = readLogs();
  logs.unshift(entry);
  writeLogs(logs.slice(0, 1000));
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
