const fs = require("fs");
const path = require("path");
const simpleGit = require("simple-git");

const LICENSE_RULES = {
  MIT: {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "MIT 协议，可自由使用、修改、商用和闭源分发",
  },
  "Apache-2.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "Apache 2.0 协议，可商用，需保留版权与许可声明",
  },
  "BSD-2-Clause": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "BSD 2-Clause 协议，宽松许可，可商用",
  },
  "BSD-3-Clause": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "BSD 3-Clause 协议，宽松许可，禁止用作者名做推广",
  },
  "GPL-3.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: true,
    riskLevel: "medium",
    riskNote: "GPL 3.0 协议，衍生作品需同协议开源",
  },
  "GPL-2.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: true,
    riskLevel: "medium",
    riskNote: "GPL 2.0 协议，衍生作品需同协议开源",
  },
  "LGPL-3.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "LGPL 3.0 协议，修改库本身需开源",
  },
  "LGPL-2.1": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "LGPL 2.1 协议，修改库本身需开源",
  },
  "MPL-2.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "MPL 2.0 文件级 Copyleft，修改文件需开源",
  },
  "AGPL-3.0": {
    canCommercialUse: false,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: true,
    riskLevel: "high",
    riskNote: "AGPL 3.0 要求网络服务场景也开源，商用风险高",
  },
  Unlicense: {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "Unlicense 近似公共领域，无明显限制",
  },
  "CC0-1.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: true,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "CC0 协议，公共领域授权",
  },
  "EPL-1.0": {
    canCommercialUse: true,
    canModify: true,
    canDistribute: true,
    canSublicense: false,
    mustOpenSource: false,
    riskLevel: "low",
    riskNote: "EPL 协议，文件级 Copyleft，可商用",
  },
};

const LICENSE_FILES = [
  "license",
  "license.md",
  "license.txt",
  "licence",
  "licence.md",
  "copying",
  "copying.md",
];

function walkDirectory(targetDir, callback) {
  const stack = [targetDir];
  while (stack.length) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".git") {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        callback(fullPath, entry.name);
      }
    }
  }
}

function scanSizeInfo(localPath) {
  let totalSize = 0;
  let fileCount = 0;
  walkDirectory(localPath, (fullPath) => {
    const stat = fs.statSync(fullPath);
    totalSize += stat.size;
    fileCount += 1;
  });
  return {
    totalSizeMB: Number((totalSize / 1024 / 1024).toFixed(2)),
    fileCount,
  };
}

function detectLanguage(localPath) {
  const extCount = {};
  const map = {
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".py": "Python",
    ".go": "Go",
    ".rs": "Rust",
    ".java": "Java",
    ".php": "PHP",
    ".rb": "Ruby",
    ".c": "C",
    ".cpp": "C++",
    ".cc": "C++",
    ".h": "C/C++",
    ".hpp": "C/C++",
    ".swift": "Swift",
    ".kt": "Kotlin",
    ".dart": "Dart",
  };
  walkDirectory(localPath, (fullPath, name) => {
    const ext = path.extname(name).toLowerCase();
    if (!ext) return;
    extCount[ext] = (extCount[ext] || 0) + 1;
  });
  const topExt = Object.keys(extCount).sort((a, b) => extCount[b] - extCount[a])[0];
  return map[topExt] || "未知";
}

function stripMarkdown(text) {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[.*?\]\(.*?\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^[#>*\-\s]+/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\r/g, "")
    .trim();
}

function extractReadmeSummary(localPath) {
  const candidates = ["README.md", "README.txt", "README"];
  const found = candidates.find((item) => fs.existsSync(path.join(localPath, item)));
  if (!found) {
    const packagePath = path.join(localPath, "package.json");
    if (fs.existsSync(packagePath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(packagePath, "utf-8"));
        return pkg.description || null;
      } catch (error) {
        return null;
      }
    }
    return null;
  }
  const content = fs.readFileSync(path.join(localPath, found), "utf-8");
  const text = stripMarkdown(content);
  const firstParagraph = text
    .split("\n\n")
    .map((item) => item.trim())
    .find((item) => item.length > 0);
  if (!firstParagraph) {
    return null;
  }
  return firstParagraph.slice(0, 200);
}

function findLicenseFile(localPath) {
  const rootFiles = fs.readdirSync(localPath);
  return rootFiles.find((fileName) => LICENSE_FILES.includes(fileName.toLowerCase())) || null;
}

function identifyLicenseType(content) {
  const text = content.toLowerCase();
  if (text.includes("mit license") || text.includes("permission is hereby granted")) return "MIT";
  if (text.includes("apache license") && text.includes("version 2.0")) return "Apache-2.0";
  if (text.includes("gnu affero")) return "AGPL-3.0";
  if (text.includes("gnu lesser") && text.includes("version 3")) return "LGPL-3.0";
  if (text.includes("gnu lesser") && text.includes("version 2.1")) return "LGPL-2.1";
  if (text.includes("gnu general public license") && text.includes("version 3")) return "GPL-3.0";
  if (text.includes("gnu general public license") && text.includes("version 2")) return "GPL-2.0";
  if (text.includes("mozilla public license")) return "MPL-2.0";
  if (text.includes("eclipse public license")) return "EPL-1.0";
  if (text.includes("unlicense")) return "Unlicense";
  if (text.includes("cc0")) return "CC0-1.0";
  if (text.includes("redistribution and use") && text.includes("bsd")) {
    if (text.includes("neither the name")) return "BSD-3-Clause";
    return "BSD-2-Clause";
  }
  return "Unknown";
}

function analyzeLicense(localPath) {
  const licenseFile = findLicenseFile(localPath);
  let packageLicense = null;
  const packagePath = path.join(localPath, "package.json");
  if (fs.existsSync(packagePath)) {
    try {
      packageLicense = JSON.parse(fs.readFileSync(packagePath, "utf-8")).license || null;
    } catch (error) {
      packageLicense = null;
    }
  }

  if (!licenseFile && !packageLicense) {
    return {
      hasLicense: false,
      licenseFile: null,
      licenseType: null,
      spdxId: null,
      canCommercialUse: false,
      canModify: false,
      canDistribute: false,
      canSublicense: false,
      mustOpenSource: false,
      riskLevel: "high",
      riskNote: "未找到 LICENSE 文件，默认保留所有权利，存在法律风险",
      licenseText: null,
    };
  }

  let licenseType = "Unknown";
  let licenseText = "";
  if (licenseFile) {
    licenseText = fs.readFileSync(path.join(localPath, licenseFile), "utf-8");
    licenseType = identifyLicenseType(licenseText);
  }
  if (licenseType === "Unknown" && packageLicense) {
    const normalized = String(packageLicense).trim();
    licenseType = LICENSE_RULES[normalized] ? normalized : "Unknown";
  }

  if (licenseType === "Unknown") {
    return {
      hasLicense: true,
      licenseFile: licenseFile || null,
      licenseType: "Unknown",
      spdxId: "Unknown",
      canCommercialUse: false,
      canModify: false,
      canDistribute: false,
      canSublicense: false,
      mustOpenSource: false,
      riskLevel: "medium",
      riskNote: "检测到 LICENSE，但无法自动识别协议，请人工确认",
      licenseText: licenseText || null,
    };
  }

  return {
    hasLicense: true,
    licenseFile: licenseFile || null,
    licenseType,
    spdxId: licenseType,
    ...LICENSE_RULES[licenseType],
    licenseText: licenseText || null,
  };
}

function analyzeProject(localPath) {
  const rootFiles = fs.readdirSync(localPath);
  const info = {
    projectType: "未知",
    framework: "未知",
    mainDeps: [],
    hasPackageJson: false,
    hasDockerfile: false,
    hasCI: false,
    entryFile: null,
  };

  info.hasDockerfile = rootFiles.some(
    (file) => /^dockerfile/i.test(file) || file === "docker-compose.yml",
  );
  info.hasCI = rootFiles.some((file) =>
    [".github", ".gitlab-ci.yml", ".circleci", "Jenkinsfile"].includes(file),
  );

  if (rootFiles.includes("package.json")) {
    info.hasPackageJson = true;
    const pkg = JSON.parse(fs.readFileSync(path.join(localPath, "package.json"), "utf-8"));
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    info.mainDeps = Object.keys(allDeps).slice(0, 15);

    if (allDeps.next) {
      info.projectType = "前端应用";
      info.framework = "Next.js";
    } else if (allDeps.nuxt) {
      info.projectType = "前端应用";
      info.framework = "Nuxt.js";
    } else if (allDeps.react) {
      info.projectType = "前端应用";
      info.framework = "React";
    } else if (allDeps.vue) {
      info.projectType = "前端应用";
      info.framework = "Vue.js";
    } else if (allDeps.angular) {
      info.projectType = "前端应用";
      info.framework = "Angular";
    } else if (allDeps.svelte) {
      info.projectType = "前端应用";
      info.framework = "Svelte";
    } else if (allDeps.express) {
      info.projectType = "后端服务";
      info.framework = "Express";
    } else if (allDeps.koa) {
      info.projectType = "后端服务";
      info.framework = "Koa";
    } else if (allDeps.nest) {
      info.projectType = "后端服务";
      info.framework = "NestJS";
    } else if (allDeps.electron) {
      info.projectType = "桌面应用";
      info.framework = "Electron";
    } else if (allDeps.vite || allDeps.webpack) {
      info.projectType = "前端应用";
      info.framework = allDeps.vite ? "Vite" : "Webpack";
    } else {
      info.projectType = "Node.js 项目";
      info.framework = "Node.js";
    }
    info.entryFile = pkg.main || "index.js";
    return info;
  }

  if (rootFiles.some((f) => ["setup.py", "pyproject.toml", "requirements.txt"].includes(f))) {
    info.projectType = "Python 项目";
    const reqPath = path.join(localPath, "requirements.txt");
    if (fs.existsSync(reqPath)) {
      const req = fs.readFileSync(reqPath, "utf-8");
      info.mainDeps = req
        .split("\n")
        .map((line) => line.trim().toLowerCase())
        .filter((line) => line && !line.startsWith("#"))
        .slice(0, 15);
    }
    if (info.mainDeps.some((d) => d.includes("django"))) info.framework = "Django";
    else if (info.mainDeps.some((d) => d.includes("flask"))) info.framework = "Flask";
    else if (info.mainDeps.some((d) => d.includes("fastapi"))) info.framework = "FastAPI";
    return info;
  }

  if (rootFiles.includes("go.mod")) {
    info.projectType = "Go 项目";
    const gomod = fs.readFileSync(path.join(localPath, "go.mod"), "utf-8");
    const moduleMatch = gomod.match(/module\s+(.+)/);
    info.framework = moduleMatch ? moduleMatch[1].split("/").pop() : "Go";
    return info;
  }

  if (rootFiles.includes("Cargo.toml")) {
    info.projectType = "Rust 项目";
    info.framework = "Rust";
    return info;
  }

  if (rootFiles.some((f) => f === "pom.xml" || f === "build.gradle")) {
    info.projectType = "Java 项目";
    info.framework = rootFiles.includes("pom.xml") ? "Maven" : "Gradle";
    return info;
  }

  if (rootFiles.some((f) => f === "CMakeLists.txt" || f === "Makefile")) {
    info.projectType = "C/C++ 项目";
    info.framework = rootFiles.includes("CMakeLists.txt") ? "CMake" : "Make";
    return info;
  }

  if (rootFiles.includes("Gemfile")) {
    info.projectType = "Ruby 项目";
    info.framework = "Ruby";
    return info;
  }

  if (rootFiles.includes("composer.json")) {
    info.projectType = "PHP 项目";
    info.framework = "PHP";
    return info;
  }

  return info;
}

function analyzeActivity(gitInfo) {
  if (!gitInfo || !gitInfo.latestCommit || !gitInfo.latestCommit.date) {
    return { lastCommitDaysAgo: null, commitFrequency: "未知", status: "unknown" };
  }
  const daysAgo = Math.floor((Date.now() - new Date(gitInfo.latestCommit.date).getTime()) / 86400000);
  if (daysAgo <= 3) return { lastCommitDaysAgo: daysAgo, commitFrequency: "非常活跃", status: "active" };
  if (daysAgo <= 14) return { lastCommitDaysAgo: daysAgo, commitFrequency: "活跃", status: "active" };
  if (daysAgo <= 60) return { lastCommitDaysAgo: daysAgo, commitFrequency: "一般", status: "moderate" };
  if (daysAgo <= 180) return { lastCommitDaysAgo: daysAgo, commitFrequency: "不活跃", status: "inactive" };
  return { lastCommitDaysAgo: daysAgo, commitFrequency: "停滞", status: "dead" };
}

async function scanRepository(localPath, remoteUrl) {
  const absolutePath = path.resolve(localPath);
  const result = {
    name: path.basename(absolutePath),
    localPath: absolutePath,
    remoteUrl: remoteUrl || null,
    language: "未知",
    addedAt: new Date().toISOString(),
    lastScannedAt: new Date().toISOString(),
  };

  if (!fs.existsSync(absolutePath)) {
    throw new Error("本地路径不存在");
  }

  try {
    const git = simpleGit({ baseDir: absolutePath });
    const status = await git.status();
    const branch = status.current || "unknown";
    const log = await git.log({ maxCount: 1 });
    const latestCommit = log.latest
      ? {
          hash: log.latest.hash,
          message: log.latest.message,
          author: log.latest.author_name,
          date: log.latest.date,
        }
      : null;

    result.gitInfo = {
      currentBranch: branch,
      latestCommit,
      branchCount: (await git.branch()).all.length,
      totalCommits: Number(log.total || 0),
    };

    if (!remoteUrl) {
      try {
        const remotes = await git.getRemotes(true);
        result.remoteUrl = remotes[0]?.refs?.fetch || null;
      } catch (error) {
        result.remoteUrl = null;
      }
    }
  } catch (error) {
    result.gitInfo = {
      currentBranch: "unknown",
      latestCommit: null,
      branchCount: 0,
      totalCommits: 0,
    };
  }

  try {
    result.sizeInfo = scanSizeInfo(absolutePath);
  } catch (error) {
    result.sizeInfo = { totalSizeMB: 0, fileCount: 0 };
  }

  try {
    result.language = detectLanguage(absolutePath);
  } catch (error) {
    result.language = "未知";
  }

  try {
    result.readmeSummary = extractReadmeSummary(absolutePath);
    result.hasReadme = Boolean(result.readmeSummary);
  } catch (error) {
    result.readmeSummary = null;
    result.hasReadme = false;
  }

  try {
    result.licenseInfo = analyzeLicense(absolutePath);
  } catch (error) {
    result.licenseInfo = {
      hasLicense: false,
      licenseType: null,
      riskLevel: "high",
      riskNote: "许可证分析失败，请手动检查",
    };
  }

  try {
    result.projectInfo = analyzeProject(absolutePath);
  } catch (error) {
    result.projectInfo = {
      projectType: "未知",
      framework: "未知",
      mainDeps: [],
      hasPackageJson: false,
      hasDockerfile: false,
      hasCI: false,
      entryFile: null,
    };
  }

  try {
    result.activityInfo = analyzeActivity(result.gitInfo);
  } catch (error) {
    result.activityInfo = { lastCommitDaysAgo: null, commitFrequency: "未知", status: "unknown" };
  }

  return result;
}

module.exports = {
  scanRepository,
};
