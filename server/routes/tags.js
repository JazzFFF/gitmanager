const express = require("express");
const { readRepositories } = require("../utils/fileDb");

const router = express.Router();

router.get("/", (req, res) => {
  const repositories = readRepositories();
  const tagMap = repositories.reduce((acc, repo) => {
    (repo.tags || []).forEach((tag) => {
      acc[tag] = (acc[tag] || 0) + 1;
    });
    return acc;
  }, {});
  const tags = Object.entries(tagMap)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
  return res.json({ success: true, data: tags });
});

module.exports = router;
