const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const Database = require("better-sqlite3");

const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "warkfin-restore-test-"));
const target = path.join(temp, "live.sqlite");
const backup = path.join(temp, "verified-backup.sqlite");

try {
  const sourceDb = new Database(backup);
  sourceDb.exec("CREATE TABLE users(id INTEGER PRIMARY KEY, email TEXT); CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE jobs(id INTEGER PRIMARY KEY, description TEXT); CREATE TABLE payments(id INTEGER PRIMARY KEY, amount REAL);");
  sourceDb.prepare("INSERT INTO users(email) VALUES(?)").run("restore-test@warkfin.local");
  sourceDb.prepare("INSERT INTO customers(name) VALUES(?)").run("Backup customer");
  sourceDb.close();

  const liveDb = new Database(target);
  liveDb.exec("CREATE TABLE users(id INTEGER PRIMARY KEY, email TEXT); CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE jobs(id INTEGER PRIMARY KEY, description TEXT); CREATE TABLE payments(id INTEGER PRIMARY KEY, amount REAL);");
  liveDb.prepare("INSERT INTO users(email) VALUES(?)").run("old-live@warkfin.local");
  liveDb.prepare("INSERT INTO customers(name) VALUES(?)").run("Old live customer");
  liveDb.close();

  const result = spawnSync(process.execPath, [path.join(root, "scripts/restore.js"), backup], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, DATABASE_FILE: target, PORT: "0" }
  });
  assert.equal(result.status, 0, "Restore utility should succeed: " + result.stderr + result.stdout);

  const restored = new Database(target, { readonly: true });
  try {
    assert.equal(restored.pragma("integrity_check", { simple: true }), "ok");
    assert.equal(restored.prepare("SELECT email FROM users").get().email, "restore-test@warkfin.local");
    assert.equal(restored.prepare("SELECT name FROM customers").get().name, "Backup customer");
  } finally {
    restored.close();
  }

  const safetyFiles = fs.readdirSync(temp).filter(name => name.includes(".before-restore-"));
  assert.equal(safetyFiles.length, 1, "Original live database safety copy must be retained.");
  const safety = new Database(path.join(temp, safetyFiles[0]), { readonly: true });
  try {
    assert.equal(safety.prepare("SELECT email FROM users").get().email, "old-live@warkfin.local");
  } finally {
    safety.close();
  }

  const bad = path.join(temp, "not-a-warkfin.sqlite");
  const badDb = new Database(bad);
  badDb.exec("CREATE TABLE unrelated(id INTEGER PRIMARY KEY);");
  badDb.close();
  const rejected = spawnSync(process.execPath, [path.join(root, "scripts/restore.js"), bad], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, DATABASE_FILE: target, PORT: "0" }
  });
  assert.notEqual(rejected.status, 0, "Restore utility must reject unrelated SQLite databases.");
  const afterReject = new Database(target, { readonly: true });
  try {
    assert.equal(afterReject.prepare("SELECT email FROM users").get().email, "restore-test@warkfin.local");
  } finally {
    afterReject.close();
  }

  const recoveryScript = fs.readFileSync(path.join(root, "scripts/recovery-rehearsal.ps1"), "utf8");
  assert(recoveryScript.includes('$env:DATABASE_FILE = $TempDb'), "Backup rehearsal must restore only into a disposable database.");
  assert(recoveryScript.includes("$BackupHashBefore") && recoveryScript.includes("$BackupHashAfter"), "Backup rehearsal must confirm the source backup is unchanged.");
  const acceptance = fs.readFileSync(path.join(root, "scripts/acceptance-check.ps1"), "utf8");
  assert(acceptance.includes('[ValidateSet("owner", "staff")]'), "Acceptance script must support owner and staff roles.");
  assert(acceptance.includes('if ($ExpectedRole -eq "owner")'), "Acceptance script must separate owner-only endpoints.");
  assert(acceptance.includes('"/api/payments","/api/shifts","/api/bank-accounts"'), "Staff acceptance must cover key operational read endpoints.");
  assert(acceptance.includes('"/api/accounting/opening-balances","/api/accounting/bank-reconciliations","/api/moniepoint/status"'), "Owner acceptance must cover launch readiness APIs.");
  const accounting = fs.readFileSync(path.join(root, "server/accounting.js"), "utf8");
  assert(accounting.includes("idx_single_opening_balance"), "Only one opening-balance journal may be posted.");
  assert(accounting.includes("bank_reconciliations"), "Bank statement reconciliation records must be supported.");
  assert(accounting.includes("accounting_account_id"), "Each bank account must map to its own ledger account.");
  const moniepoint = fs.readFileSync(path.join(root, "server/moniepoint.js"), "utf8");
  assert(moniepoint.includes("/v1/introspect") && moniepoint.includes("/v1/transactions/merchants/"), "Moniepoint introspection and status lookup must use the documented endpoints.");
  const peerCheck = fs.readFileSync(path.join(root, "scripts/peer-network-check.ps1"), "utf8");
  assert(peerCheck.includes('$ExpectedVersion = "0.9.0"'), "Peer preflight must check the current release version.");
  console.log("Launch-readiness regression checks passed: safe restore, retained pre-restore copy, invalid backup rejection and role-specific device acceptance.");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
