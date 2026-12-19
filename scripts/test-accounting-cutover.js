const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "warkfin-cutover-test-"));
process.env.DATABASE_FILE = path.join(temp, "cutover.sqlite");
process.env.BOOTSTRAP_OWNER_NAME = "Cutover Test Owner";
process.env.BOOTSTRAP_OWNER_EMAIL = "cutover-test@warkfin.local";
process.env.BOOTSTRAP_OWNER_PASSWORD = "Temporary-Test-Password-123!";
const db = require("../server/db");
const { installAccountingSchema, createOpeningBalanceJournal } = require("../server/accounting");

try {
  installAccountingSchema(db);
  const owner = db.prepare("SELECT id FROM users WHERE role='owner'").get();
  assert.throws(() => createOpeningBalanceJournal(db, {
    entryDate:"2027-01-04", memo:"Unbalanced", userId:owner.id,
    lines:[{account_code:"1000",debit:100000,credit:0},{account_code:"3000",debit:0,credit:90000}]
  }), /not balanced/i);
  assert.throws(() => createOpeningBalanceJournal(db, {
    entryDate:"2027-01-04", memo:"Income account is invalid", userId:owner.id,
    lines:[{account_code:"1000",debit:100000,credit:0},{account_code:"4000",debit:0,credit:100000}]
  }), /balance-sheet accounts/i);
  const posted = createOpeningBalanceJournal(db, {
    entryDate:"2027-01-04", memo:"Approved opening balances", userId:owner.id,
    lines:[
      {account_code:"1000",debit:100000,credit:0,description:"Verified cash count"},
      {account_code:"1020",debit:50000,credit:0,description:"Verified bank statement"},
      {account_code:"3000",debit:0,credit:150000,description:"Approved owner capital"}
    ]
  });
  assert.equal(posted.total_debits,150000);
  assert.equal(posted.total_credits,150000);
  assert.throws(() => createOpeningBalanceJournal(db, {
    entryDate:"2027-01-04", memo:"Duplicate", userId:owner.id,
    lines:[{account_code:"1000",debit:1,credit:0},{account_code:"3000",debit:0,credit:1}]
  }), /already exists/i);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM journal_entries WHERE source_type='opening_balance'").get().n,1);
  const total = db.prepare("SELECT SUM(debit) d,SUM(credit) c FROM journal_lines WHERE journal_entry_id=?").get(posted.id);
  assert.equal(total.d,total.c);
  console.log("Accounting cutover tests passed: rejects imbalance and income accounts, posts a balanced one-time opening journal, and prevents duplicate cutover.");
} finally {
  try { db.close(); } catch {}
  try { fs.rmSync(temp,{recursive:true,force:true}); } catch {}
}
