const fs = require("fs");
const path = require("path");

const dataFile = path.resolve(__dirname, "../../data/repositories.json");
const settingsFile = path.resolve(__dirname, "../../data/settings.json");

function ensureDataFile() {
  const dataDir = path.dirname(dataFile);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, "[]", "utf-8");
  }
}

function readRepositories() {
  ensureDataFile();
  const content = fs.readFileSync(dataFile, "utf-8");
  if (!content.trim()) {
    return [];
  }
  try {
    const data = JSON.parse(content);
    return Array.isArray(data) ? data : [];
  } catch (error) {
    return [];
  }
}

function writeRepositories(repositories) {
  ensureDataFile();
  const tempFile = `${dataFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(repositories, null, 2), "utf-8");
  fs.renameSync(tempFile, dataFile);
}

function ensureSettingsFile() {
  const dataDir = path.dirname(settingsFile);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(
      settingsFile,
      JSON.stringify(
        {
          autoPullEnabled: false,
          intervalMinutes: 60,
          lastRunAt: null,
          lastRunSummary: null,
          runHistory: [],
        },
        null,
        2,
      ),
      "utf-8",
    );
  }
}

function readSettings() {
  ensureSettingsFile();
  const content = fs.readFileSync(settingsFile, "utf-8");
  try {
    const parsed = JSON.parse(content);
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
  ensureSettingsFile();
  const tempFile = `${settingsFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(settings, null, 2), "utf-8");
  fs.renameSync(tempFile, settingsFile);
}

module.exports = {
  readRepositories,
  writeRepositories,
  readSettings,
  writeSettings,
};
