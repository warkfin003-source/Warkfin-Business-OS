const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "warkfin-accounting-test-"));
process.env.DATABASE_FILE = path.join(temp, "accounting-test.sqlite");
process.env.BOOTSTRAP_OWNER_NAME = "Accounting Test Owner";
process.env.BOOTSTRAP_OWNER_EMAIL = "accounting-test@warkfin.local";
process.env.BOOTSTRAP_OWNER_PASSWORD = "Temporary-Test-Password-123!";
const db = require("../server/db");
const { installAccountingSchema, postOperationalJournal, ensureBankAccountLedgerMapping, bankBookBalance, cashAccountCode, expenseAccountCode } = require("../server/accounting");

try {
  installAccountingSchema(db);
  const accounts = db.prepare("SELECT * FROM accounting_accounts ORDER BY code").all();
  assert(accounts.length >= 20, "Default chart of accounts was not seeded");
  const cash = db.prepare("SELECT id FROM accounting_accounts WHERE code='1000'").get();
  const revenue = db.prepare("SELECT id FROM accounting_accounts WHERE code='4000'").get();
  const rent = db.prepare("SELECT id FROM accounting_accounts WHERE code='5100'").get();
  const capital = db.prepare("SELECT id FROM accounting_accounts WHERE code='3000'").get();
  const owner = db.prepare("SELECT id FROM users WHERE role='owner'").get();

  const insertEntry = db.prepare("INSERT INTO journal_entries(entry_no,entry_date,memo,created_by) VALUES(?,?,?,?)");
  const insertLine = db.prepare("INSERT INTO journal_lines(journal_entry_id,account_id,description,debit,credit) VALUES(?,?,?,?,?)");
  const tx = db.transaction(() => {
    const opening = insertEntry.run("JE-TEST-0001","2026-12-01","Verified test opening balance",owner.id);
    insertLine.run(opening.lastInsertRowid,cash.id,"Cash opening",50000,0);
    insertLine.run(opening.lastInsertRowid,capital.id,"Owner capital",0,50000);
    const income = insertEntry.run("JE-TEST-0002","2026-12-02","Test service income",owner.id);
    insertLine.run(income.lastInsertRowid,cash.id,"Cash received",10000,0);
    insertLine.run(income.lastInsertRowid,revenue.id,"Service revenue",0,10000);
    const expense = insertEntry.run("JE-TEST-0003","2026-12-03","Test rent payment",owner.id);
    insertLine.run(expense.lastInsertRowid,rent.id,"Rent paid",5000,0);
    insertLine.run(expense.lastInsertRowid,cash.id,"Cash paid",0,5000);
  });
  tx();

  const tb = db.prepare(`
    SELECT COALESCE(SUM(l.debit),0) debits,COALESCE(SUM(l.credit),0) credits
    FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
    WHERE e.status='posted' AND e.entry_date<=?
  `).get("2026-12-31");
  assert.equal(tb.debits,65000);
  assert.equal(tb.credits,65000);

  const pnl = db.prepare(`
    SELECT a.account_type,
      SUM(CASE WHEN a.account_type='income' THEN l.credit-l.debit ELSE l.debit-l.credit END) amount
    FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
    JOIN accounting_accounts a ON a.id=l.account_id
    WHERE e.status='posted' AND e.entry_date BETWEEN ? AND ?
      AND a.account_type IN ('income','expense') GROUP BY a.account_type
  `).all("2026-12-01","2026-12-31");
  const income = pnl.find(x=>x.account_type==="income").amount;
  const expenses = pnl.find(x=>x.account_type==="expense").amount;
  assert.equal(income,10000);
  assert.equal(expenses,5000);

  const assets = db.prepare("SELECT SUM(l.debit-l.credit) n FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id JOIN accounting_accounts a ON a.id=l.account_id WHERE e.status='posted' AND e.entry_date<=? AND a.account_type='asset'").get("2026-12-31").n;
  const equity = db.prepare("SELECT SUM(l.credit-l.debit) n FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id JOIN accounting_accounts a ON a.id=l.account_id WHERE e.status='posted' AND e.entry_date<=? AND a.account_type='equity'").get("2026-12-31").n;
  assert.equal(assets,55000);
  assert.equal(equity + income - expenses,55000);

  const paymentJournalId = postOperationalJournal(db, {
    sourceType:"payment",sourceId:501,userId:owner.id,memo:"Automated test customer receipt",
    entryDate:"2026-12-04",
    lines:[{code:"1000",debit:2500},{code:"4000",credit:2500}]
  });
  const duplicateJournalId = postOperationalJournal(db, {
    sourceType:"payment",sourceId:501,userId:owner.id,memo:"Duplicate should be ignored",
    entryDate:"2026-12-04",
    lines:[{code:"1000",debit:2500},{code:"4000",credit:2500}]
  });
  assert.equal(paymentJournalId,duplicateJournalId,"Repeated source posting must reuse the original journal");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM journal_entries WHERE source_type='payment' AND source_id=501").get().n,1);
  const defaultDateJournal = postOperationalJournal(db, {
    sourceType:"expense",sourceId:502,userId:owner.id,memo:"Default WAT date test",
    lines:[{code:"5100",debit:100,credit:0},{code:"1000",debit:0,credit:100}]
  });
  const expectedWAT = new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  assert.equal(db.prepare("SELECT entry_date FROM journal_entries WHERE id=?").get(defaultDateJournal).entry_date,expectedWAT,
    "Operational journal posting without an explicit date must default to the current Africa/Lagos business date.");
  assert.equal(cashAccountCode("pos",9),"1010");
  assert.equal(cashAccountCode("transfer",9),"1020");
  assert.equal(cashAccountCode("cash",null),"1000");

  const bankId = db.prepare("INSERT INTO bank_accounts(bank_name,account_name,account_number,account_type,opening_balance) VALUES(?,?,?,?,?)")
    .run("Test Bank","Warkfin Test Account","1234567890","business",10000).lastInsertRowid;
  const bankLedger = ensureBankAccountLedgerMapping(db,bankId);
  assert.match(bankLedger.code,/^102\d{4,}$/);
  assert.equal(cashAccountCode("transfer",bankId,db),bankLedger.code,"Transfer journals must post to the selected bank's own ledger account.");
  db.prepare("INSERT INTO payments(amount,method,received_by,account_id) VALUES(?,?,?,?)").run(2000,"transfer",owner.id,bankId);
  db.prepare("INSERT INTO expenses(description,category,amount,method,recorded_by,account_id) VALUES(?,?,?,?,?,?)").run("Test bank expense","utilities",500,"transfer",owner.id,bankId);
  assert.equal(bankBookBalance(db,bankId,"2026-12-31"),11500,"Bank book balance must include opening funds, deposits and payments out.");
  const mappedId = bankLedger.id;
  installAccountingSchema(db);
  assert.equal(db.prepare("SELECT accounting_account_id FROM bank_accounts WHERE id=?").get(bankId).accounting_account_id,mappedId,"Bank ledger mapping must be stable across repeated installation.");

  assert.equal(expenseAccountCode("Internet and Data"),"5300");
  assert.equal(expenseAccountCode("Unclassified"),"5900");

  installAccountingSchema(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM accounting_accounts").get().n,accounts.length+1,"Chart seeding must be repeatable and retain the one bank subledger account.");
  console.log("Accounting schema, balanced journals, financial calculations, idempotent operational posting, account mapping and repeat installation checks passed.");
} finally {
  try { db.close(); } catch {}
  try { fs.rmSync(temp,{recursive:true,force:true}); } catch {}
}
