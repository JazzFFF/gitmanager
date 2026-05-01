const express = require("express");
const { readRepositories } = require("../utils/fileDb");

const router = express.Router();

function groupCount(items, keyGetter) {
  return items.reduce((acc, item) => {
    const key = keyGetter(item) || "未知";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
}

router.get("/", (req, res) => {
  const repositories = readRepositories();
  const totalSizeMB = repositories.reduce((sum, repo) => sum + Number(repo.sizeInfo?.totalSizeMB || 0), 0);
  const stats = {
    totalCount: repositories.length,
    totalSizeMB: Number(totalSizeMB.toFixed(2)),
    languageDistribution: groupCount(repositories, (repo) => repo.language),
    tagDistribution: repositories.reduce((acc, repo) => {
      (repo.tags || []).forEach((tag) => {
        acc[tag] = (acc[tag] || 0) + 1;
      });
      return acc;
    }, {}),
    licenseDistribution: groupCount(repositories, (repo) => repo.licenseInfo?.licenseType || "无许可证"),
    riskDistribution: groupCount(repositories, (repo) => repo.licenseInfo?.riskLevel || "high"),
    projectTypeDistribution: groupCount(repositories, (repo) => repo.projectInfo?.projectType || "未知"),
    activityDistribution: groupCount(repositories, (repo) => repo.activityInfo?.status || "unknown"),
    topSizeRepositories: [...repositories]
      .sort((a, b) => Number(b.sizeInfo?.totalSizeMB || 0) - Number(a.sizeInfo?.totalSizeMB || 0))
      .slice(0, 10)
      .map((repo) => ({
        id: repo.id,
        name: repo.name,
        sizeMB: Number(repo.sizeInfo?.totalSizeMB || 0),
      })),
  };
  return res.json({ success: true, data: stats });
});

module.exports = router;
