require("dotenv").config();
const fs = require("fs");
const path = require("path");
const db = require("../server/db");

(async () => {
  const folder = path.resolve(process.env.BACKUP_DIR || "./data/backups");
  fs.mkdirSync(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(folder, `warkfin-${stamp}.sqlite`);
  try {
    await db.backup(target);
    db.close();
    console.log(`Database backup completed: ${target}`);
  } catch (error) {
    console.error("Database backup failed:", error.message);
    try { db.close(); } catch {}
    process.exitCode = 1;
  }
})();
