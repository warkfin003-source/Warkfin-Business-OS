require("dotenv").config();
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const db = require("../server/db");
(async () => {
  const folder = path.resolve(process.env.BACKUP_DIR || "./data/backups");
  const retentionDays = Math.max(7, Number(process.env.BACKUP_RETENTION_DAYS || 30));
  fs.mkdirSync(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(folder, "warkfin-" + stamp + ".sqlite");
  try {
    await db.backup(target);
    const check = new Database(target, { readonly: true });
    const integrity = check.pragma("integrity_check", { simple: true });
    check.close();
    if (integrity !== "ok") throw new Error("Backup integrity check failed: " + integrity);
    const cutoff = Date.now() - retentionDays * 86400000;
    for (const name of fs.readdirSync(folder)) {
      if (!/^warkfin-.*\.sqlite$/.test(name)) continue;
      const file = path.join(folder, name);
      if (file !== target && fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file);
    }
    console.log("Verified database backup: " + target);
    console.log("Retention policy: " + retentionDays + " days.");
  } catch (error) {
    console.error("Database backup failed:", error.message);
    process.exitCode = 1;
  } finally { try { db.close(); } catch {} }
})();