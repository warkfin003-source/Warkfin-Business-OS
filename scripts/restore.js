require("dotenv").config();
const fs = require("fs");
const path = require("path");
const net = require("net");
const Database = require("better-sqlite3");

async function portIsOpen(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  });
}

function validateDatabase(file, label) {
  const check = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = check.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(label + " integrity check failed: " + integrity);
    const tables = new Set(check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
    for (const required of ["users", "customers", "jobs", "payments"]) {
      if (!tables.has(required)) throw new Error(label + " is missing required Warkfin table: " + required);
    }
  } finally {
    check.close();
  }
}

(async () => {
  const source = process.argv[2];
  if (!source) throw new Error("Usage: node scripts/restore.js <backup-file.sqlite>");

  const backup = path.resolve(source);
  const target = path.resolve(process.env.DATABASE_FILE || "./data/warkfin.sqlite");
  const samePath = process.platform === "win32"
    ? backup.toLowerCase() === target.toLowerCase()
    : backup === target;

  if (!fs.existsSync(backup)) throw new Error("Backup file does not exist: " + backup);
  if (samePath) throw new Error("The backup file cannot be the live database.");
  if (await portIsOpen(Number(process.env.PORT || 3001))) {
    throw new Error("Warkfin appears to be running. Stop the server before restoring.");
  }

  // Validate the source before touching the current database.
  validateDatabase(backup, "Selected backup");

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const stage = target + ".restore-staging-" + process.pid + ".sqlite";
  const safety = target + ".before-restore-" + stamp + ".sqlite";
  const rollback = target + ".restore-rollback-" + process.pid;

  try {
    if (fs.existsSync(stage)) fs.unlinkSync(stage);
    fs.copyFileSync(backup, stage);
    validateDatabase(stage, "Staged backup");

    if (fs.existsSync(target)) {
      // Checkpoint WAL before making a standalone safety copy. A busy result
      // means another connection still prevents a safe checkpoint.
      const live = new Database(target, { timeout: 5000 });
      try {
        const checkpoint = live.pragma("wal_checkpoint(TRUNCATE)")[0];
        if (checkpoint && Number(checkpoint.busy) !== 0) {
          throw new Error("The live database is still busy. Stop all Warkfin processes and retry.");
        }
      } finally {
        live.close();
      }

      fs.copyFileSync(target, safety);
      // Keep a second same-volume rollback path until the restored file passes
      // its post-install integrity check.
      fs.renameSync(target, rollback);
    }

    for (const suffix of ["-wal", "-shm"]) {
      const sidecar = target + suffix;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }

    try {
      fs.renameSync(stage, target);
      validateDatabase(target, "Restored database");
    } catch (installError) {
      if (fs.existsSync(target)) fs.unlinkSync(target);
      if (fs.existsSync(rollback)) fs.renameSync(rollback, target);
      throw installError;
    }

    if (fs.existsSync(rollback)) fs.unlinkSync(rollback);
    if (fs.existsSync(target + "-wal")) fs.unlinkSync(target + "-wal");
    if (fs.existsSync(target + "-shm")) fs.unlinkSync(target + "-shm");

    if (fs.existsSync(safety)) console.log("Current database safety copy: " + safety);
    console.log("Restore completed and verified. Start Warkfin Business OS again.");
  } finally {
    if (fs.existsSync(stage)) fs.unlinkSync(stage);
    // If an error occurred after moving the original file, restore it rather
    // than leave the configured database path missing.
    if (!fs.existsSync(target) && fs.existsSync(rollback)) fs.renameSync(rollback, target);
  }
})().catch(error => {
  console.error("RESTORE STOPPED:", error.message);
  process.exitCode = 1;
});
