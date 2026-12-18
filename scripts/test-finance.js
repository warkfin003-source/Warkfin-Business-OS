const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "warkfin-finance-test-"));
process.env.DATABASE_FILE = path.join(temp, "finance-test.sqlite");
process.env.BOOTSTRAP_OWNER_NAME = "Test Owner";
process.env.BOOTSTRAP_OWNER_EMAIL = "test-owner@warkfin.local";
process.env.BOOTSTRAP_OWNER_PASSWORD = "Temporary-Test-Password-123!";
const db = require("../server/db");

try {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name);
  for (const name of ["bank_accounts", "credit_sales", "debt_payments", "supplier_payments", "staff_shifts"]) assert(tables.includes(name), "Missing table: " + name);
  for (const [table,column] of [["customers","customer_no"],["customers","phone"],["customers","email"],["customers","institution"],["customers","faculty"],["customers","department"],["customers","matric_no"],["customers","programme"],["customers","level"],["customers","alternate_phone"],["jobs","job_date"]]) {
    const cols=db.prepare("PRAGMA table_info(" + table + ")").all().map(x=>x.name);
    assert(cols.includes(column), "Missing customer/job migration column " + table + "." + column);
  }
  for (const [table, column] of [["payments","account_id"],["payments","terminal_provider"],["expenses","account_id"],["purchases","account_id"],["payment_refunds","account_id"]]) {
    const cols = db.prepare("PRAGMA table_info(" + table + ")").all().map(x => x.name);
    assert(cols.includes(column), "Missing migrated column " + table + "." + column);
  }

  const account = db.prepare("INSERT INTO bank_accounts(bank_name,account_name,account_number,opening_balance) VALUES(?,?,?,?)")
    .run("Test Bank", "Warkfin ICT Center", "0123456789", 100);
  const owner = db.prepare("SELECT id FROM users WHERE role='owner'").get();
  const customer = db.prepare("INSERT INTO customers(name,created_by) VALUES(?,?)").run("Test Customer", owner.id);
  const payment = db.prepare("INSERT INTO payments(customer_id,amount,method,received_by,account_id,terminal_provider) VALUES(?,?,?,?,?,?)")
    .run(customer.lastInsertRowid, 1000, "transfer", owner.id, account.lastInsertRowid, null);
  db.prepare("INSERT INTO expenses(description,category,amount,method,recorded_by,account_id) VALUES(?,?,?,?,?,?)")
    .run("Test expense", "Test", 100, "transfer", owner.id, account.lastInsertRowid);
  db.prepare("INSERT INTO payment_refunds(payment_id,amount,reason,method,refunded_by,account_id) VALUES(?,?,?,?,?,?)")
    .run(payment.lastInsertRowid, 50, "Test refund", "transfer", owner.id, account.lastInsertRowid);
  const sale = db.prepare("INSERT INTO credit_sales(invoice_no,customer_id,description,total,created_by) VALUES(?,?,?,?,?)")
    .run("CR-TEST-00001", customer.lastInsertRowid, "Test credit sale", 500, owner.id);
  db.prepare("INSERT INTO debt_payments(credit_sale_id,amount,method,account_id,received_by) VALUES(?,?,?,?,?)")
    .run(sale.lastInsertRowid, 200, "transfer", account.lastInsertRowid, owner.id);

  const supplier = db.prepare("INSERT INTO suppliers(name) VALUES(?)").run("Test Supplier");
  const product = db.prepare("INSERT INTO products(name) VALUES(?)").run("Test Product");
  db.prepare("INSERT INTO purchases(purchase_no,supplier_id,product_id,quantity,unit_cost,total,method,recorded_by) VALUES(?,?,?,?,?,?,?,?)").run("PUR-TEST-00001",supplier.lastInsertRowid,product.lastInsertRowid,2,50,100,"credit",owner.id);
  db.prepare("INSERT INTO supplier_payments(supplier_id,amount,method,account_id,paid_by) VALUES(?,?,?,?,?)").run(supplier.lastInsertRowid,25,"transfer",account.lastInsertRowid,owner.id);
  const supplierBalance = db.prepare("SELECT (SELECT COALESCE(SUM(total),0) FROM purchases WHERE supplier_id=? AND method='credit')-(SELECT COALESCE(SUM(amount),0) FROM supplier_payments WHERE supplier_id=?) balance").get(supplier.lastInsertRowid,supplier.lastInsertRowid).balance;
  assert.equal(supplierBalance,75,"Supplier credit balance calculation is incorrect");
  db.prepare("INSERT INTO staff_shifts(user_id,opening_float) VALUES(?,?)").run(owner.id,200);

  const balance = db.prepare("SELECT a.opening_balance+COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.account_id=a.id AND p.method IN ('transfer','pos')),0)+COALESCE((SELECT SUM(d.amount) FROM debt_payments d WHERE d.account_id=a.id AND d.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.account_id=a.id AND e.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.account_id=a.id AND r.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.account_id=a.id AND sp.method IN ('transfer','pos')),0) balance FROM bank_accounts a WHERE a.id=?").get(account.lastInsertRowid).balance;
  assert.equal(balance, 1125, "Bank account balance calculation is incorrect after supplier settlement");
  assert.equal(db.prepare("SELECT total-COALESCE(SUM(amount),0) balance FROM credit_sales d LEFT JOIN debt_payments p ON p.credit_sale_id=d.id WHERE d.id=? GROUP BY d.id").get(sale.lastInsertRowid).balance, 300);

  db.close();
  delete require.cache[require.resolve("../server/db")];
  const reopened = require("../server/db");
  assert.equal(reopened.prepare("SELECT COUNT(*) n FROM bank_accounts").get().n, 1, "Migration must be safe on a second startup");
  reopened.close();
  console.log("Finance schema, bank and supplier balances, debt balance, shift schema and repeat-startup checks passed.");
} finally {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch {}
}
