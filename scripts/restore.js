require("dotenv").config();
const fs = require("fs");
const path = require("path");
const net = require("net");
const Database = require("better-sqlite3");
async function portIsOpen(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(700);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  });
}
(async () => {
  const source = process.argv[2];
  if (!source) throw new Error("Usage: node scripts/restore.js <backup-file.sqlite>");
  const backup = path.resolve(source);
  const target = path.resolve(process.env.DATABASE_FILE || "./data/warkfin.sqlite");
  if (!fs.existsSync(backup)) throw new Error("Backup file does not exist: " + backup);
  if (backup === target) throw new Error("The backup file cannot be the live database.");
  if (await portIsOpen(Number(process.env.PORT || 3001))) throw new Error("Warkfin appears to be running. Stop the server before restoring.");
  const check = new Database(backup, { readonly: true, fileMustExist: true });
  try {
    if (check.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("Backup integrity check failed.");
    if (!check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get()) throw new Error("This is not a Warkfin database.");
  } finally { check.close(); }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) {
    const safety = target + ".before-restore-" + new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(target, safety);
    console.log("Current database safety copy: " + safety);
  }
  for (const suffix of ["-wal", "-shm"]) { const sidecar = target + suffix; if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar); }
  fs.copyFileSync(backup, target);
  const restored = new Database(target, { readonly: true });
  try { if (restored.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("Restored database failed integrity check."); }
  finally { restored.close(); }
  console.log("Restore completed and verified. Start Warkfin Business OS again.");
})().catch(error => { console.error("RESTORE STOPPED:", error.message); process.exitCode = 1; });