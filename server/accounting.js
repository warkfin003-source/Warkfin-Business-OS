const DEFAULT_ACCOUNTS = [
  ["1000","Cash on Hand","asset","cash","debit"],
  ["1010","Moniepoint / POS Clearing","asset","bank","debit"],
  ["1020","Bank Accounts","asset","bank","debit"],
  ["1100","Accounts Receivable","asset","receivable","debit"],
  ["1200","Inventory","asset","inventory","debit"],
  ["1500","Equipment & Computers","asset","fixed_asset","debit"],
  ["1590","Accumulated Depreciation","asset","contra_asset","credit"],
  ["2000","Accounts Payable","liability","payable","credit"],
  ["2100","Loans Payable","liability","loan","credit"],
  ["3000","Owner Capital","equity","capital","credit"],
  ["3100","Owner Drawings","equity","drawings","debit"],
  ["3200","Retained Earnings","equity","retained_earnings","credit"],
  ["4000","Service Revenue","income","operating_revenue","credit"],
  ["4100","Product Sales","income","sales_revenue","credit"],
  ["4900","Other Income","income","other_revenue","credit"],
  ["5000","Cost of Goods Sold","expense","cost_of_sales","debit"],
  ["5100","Rent Expense","expense","operating_expense","debit"],
  ["5200","Utilities Expense","expense","operating_expense","debit"],
  ["5300","Internet & Data Expense","expense","operating_expense","debit"],
  ["5400","Staff & Contract Labour","expense","operating_expense","debit"],
  ["5500","Repairs & Maintenance","expense","operating_expense","debit"],
  ["5600","Transport & Logistics","expense","operating_expense","debit"],
  ["5700","Office Supplies","expense","operating_expense","debit"],
  ["5900","Other Operating Expenses","expense","operating_expense","debit"]
];

function installAccountingSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounting_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('asset','liability','equity','income','expense')),
      subtype TEXT NOT NULL DEFAULT 'general',
      normal_side TEXT NOT NULL CHECK(normal_side IN ('debit','credit')),
      active INTEGER NOT NULL DEFAULT 1,
      system_account INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS journal_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_no TEXT NOT NULL UNIQUE,
      entry_date TEXT NOT NULL,
      memo TEXT NOT NULL,
      source_type TEXT,
      source_id INTEGER,
      status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('posted','void')),
      created_by INTEGER REFERENCES users(id),
      posted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS journal_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id),
      account_id INTEGER NOT NULL REFERENCES accounting_accounts(id),
      description TEXT,
      debit REAL NOT NULL DEFAULT 0 CHECK(debit >= 0),
      credit REAL NOT NULL DEFAULT 0 CHECK(credit >= 0),
      CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
    );
    CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(entry_date,status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_entries_source_unique
      ON journal_entries(source_type,source_id)
      WHERE source_type IN ('payment','refund','expense','purchase','credit_sale','debt_payment','supplier_payment')
        AND source_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_id,journal_entry_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_single_opening_balance
      ON journal_entries(source_type) WHERE source_type='opening_balance';
  `);
  const insert = db.prepare("INSERT OR IGNORE INTO accounting_accounts(code,name,account_type,subtype,normal_side,system_account) VALUES(?,?,?,?,?,1)");
  const seed = db.transaction(rows => rows.forEach(row => insert.run(...row)));
  seed(DEFAULT_ACCOUNTS);
  const bankTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bank_accounts'").get();
  if (bankTable) {
    const columns = db.prepare("PRAGMA table_info(bank_accounts)").all().map(x => x.name);
    if (!columns.includes("accounting_account_id")) {
      db.exec("ALTER TABLE bank_accounts ADD COLUMN accounting_account_id INTEGER REFERENCES accounting_accounts(id)");
    }
    const bankRows = db.prepare("SELECT id FROM bank_accounts WHERE accounting_account_id IS NULL ORDER BY id").all();
    for (const row of bankRows) ensureBankAccountLedgerMapping(db, row.id);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS bank_reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id),
      statement_date TEXT NOT NULL,
      statement_balance REAL NOT NULL,
      book_balance REAL NOT NULL,
      variance REAL NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('matched','review')),
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(bank_account_id,statement_date)
    );
  `);
}


function ensureBankAccountLedgerMapping(db, bankAccountId) {
  const bank = db.prepare("SELECT id,bank_name,account_name,account_number,accounting_account_id FROM bank_accounts WHERE id=?").get(Number(bankAccountId));
  if (!bank) throw new Error("Bank account not found.");
  if (bank.accounting_account_id) {
    const mapped = db.prepare("SELECT id,code FROM accounting_accounts WHERE id=?").get(bank.accounting_account_id);
    if (mapped) return mapped;
  }
  let code = String(1020000 + Number(bank.id));
  while (db.prepare("SELECT 1 FROM accounting_accounts WHERE code=?").get(code)) code = String(Number(code) + 1);
  const suffix = String(bank.account_number || "").slice(-4);
  const name = (bank.bank_name + " - " + bank.account_name + (suffix ? " (..."+suffix+")" : "")).slice(0,120);
  const result = db.prepare("INSERT INTO accounting_accounts(code,name,account_type,subtype,normal_side,system_account) VALUES(?,?,'asset','bank','debit',0)").run(code,name);
  db.prepare("UPDATE bank_accounts SET accounting_account_id=? WHERE id=?").run(result.lastInsertRowid,bank.id);
  return { id: result.lastInsertRowid, code };
}

function bankBookBalance(db, bankAccountId, statementDate) {
  const row = db.prepare(`
    SELECT a.opening_balance
      + COALESCE((SELECT SUM(amount) FROM payments WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0)
      + COALESCE((SELECT SUM(amount) FROM debt_payments WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0)
      - COALESCE((SELECT SUM(amount) FROM expenses WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0)
      - COALESCE((SELECT SUM(total) FROM purchases WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0)
      - COALESCE((SELECT SUM(amount) FROM payment_refunds WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0)
      - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE account_id=a.id AND method IN ('transfer','pos') AND date(created_at,'+1 hour')<=?),0) balance
    FROM bank_accounts a WHERE a.id=?
  `).get(statementDate,statementDate,statementDate,statementDate,statementDate,statementDate,bankAccountId);
  if (!row) throw new Error("Bank account not found.");
  return money(row.balance);
}

const currentDateWAT = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  return parts.find(x => x.type === "year").value + "-" +
    parts.find(x => x.type === "month").value + "-" +
    parts.find(x => x.type === "day").value;
};

const validDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z"));
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const money = n => round2(n || 0);

// Post one operational transaction exactly once. Call inside the caller's
// SQLite transaction so the source record and its journal either both commit
// or both roll back.
function postOperationalJournal(db, { sourceType, sourceId, memo, userId, lines, entryDate }) {
  if (!sourceType || !Number.isInteger(Number(sourceId)) || Number(sourceId) <= 0) {
    throw new Error("A valid accounting source reference is required.");
  }
  const existing = db.prepare(
    "SELECT id,entry_no FROM journal_entries WHERE source_type=? AND source_id=?"
  ).get(String(sourceType), Number(sourceId));
  if (existing) return existing.id;

  if (!Array.isArray(lines) || lines.length < 2) throw new Error("Accounting journal requires at least two lines.");
  const normalized = lines.map(line => {
    const account = db.prepare("SELECT id,active FROM accounting_accounts WHERE code=?").get(String(line.code));
    const debit = money(line.debit || 0), credit = money(line.credit || 0);
    if (!account || !account.active || (debit > 0) === (credit > 0) || !Number.isFinite(debit + credit)) {
      throw new Error("Operational accounting mapping is invalid for account " + line.code + ".");
    }
    return { accountId: account.id, debit, credit, description: String(line.description || "").slice(0,250) || null };
  });
  const debits = money(normalized.reduce((sum,line)=>sum+line.debit,0));
  const credits = money(normalized.reduce((sum,line)=>sum+line.credit,0));
  if (debits <= 0 || Math.abs(debits-credits) > 0.009) throw new Error("Operational accounting journal is not balanced.");

  const date = entryDate || currentDateWAT();
  if (!validDate(date)) throw new Error("Operational accounting date is invalid.");
  const next = db.prepare("SELECT COALESCE(MAX(id),0)+1 n FROM journal_entries").get().n;
  const entryNo = "JE-" + String(next).padStart(7,"0");
  const result = db.prepare(
    "INSERT INTO journal_entries(entry_no,entry_date,memo,source_type,source_id,created_by) VALUES(?,?,?,?,?,?)"
  ).run(entryNo,date,String(memo || sourceType).slice(0,500),String(sourceType),Number(sourceId),userId || null);
  const add = db.prepare("INSERT INTO journal_lines(journal_entry_id,account_id,description,debit,credit) VALUES(?,?,?,?,?)");
  for (const line of normalized) add.run(result.lastInsertRowid,line.accountId,line.description,line.debit,line.credit);
  return result.lastInsertRowid;
}

function cashAccountCode(method, accountId, db) {
  if (method === "pos") return "1010";
  if (method === "transfer" || (method === "other" && accountId)) {
    if (accountId && db) {
      const mapped = db.prepare("SELECT a.code FROM bank_accounts b JOIN accounting_accounts a ON a.id=b.accounting_account_id WHERE b.id=?").get(Number(accountId));
      if (mapped) return mapped.code;
    }
    return "1020";
  }
  return "1000";
}

function expenseAccountCode(category) {
  const value = String(category || "").toLowerCase();
  if (/rent|lease/.test(value)) return "5100";
  if (/electric|power|water|utility/.test(value)) return "5200";
  if (/internet|data|airtime|wifi/.test(value)) return "5300";
  if (/staff|salary|wage|labour/.test(value)) return "5400";
  if (/repair|maintenance/.test(value)) return "5500";
  if (/transport|delivery|logistic|fuel/.test(value)) return "5600";
  if (/office|stationery|suppl/.test(value)) return "5700";
  return "5900";
}

function createOpeningBalanceJournal(db, { entryDate, memo, lines, userId }) {
  if (!validDate(entryDate)) throw new Error("Enter a valid opening-balance date.");
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > 100) {
    throw new Error("Opening balances require between 2 and 100 account lines.");
  }
  const already = db.prepare("SELECT id,entry_no,entry_date FROM journal_entries WHERE source_type='opening_balance' LIMIT 1").get();
  if (already) throw new Error("An opening-balance journal already exists. It cannot be posted twice.");
  const prior = db.prepare("SELECT COUNT(*) n FROM journal_entries").get().n;
  if (prior > 0) throw new Error("Existing journals must be reconciled or migrated before opening balances can be posted. No opening entry was created.");
  const normalized = lines.map(line => {
    const code = String(line.account_code || "").trim();
    const account = db.prepare("SELECT id,account_type,active FROM accounting_accounts WHERE code=?").get(code);
    const debit = money(line.debit || 0), credit = money(line.credit || 0);
    if (!account || !account.active || !["asset","liability","equity"].includes(account.account_type)) {
      throw new Error("Opening balances may use only active balance-sheet accounts. Invalid account: " + code);
    }
    if (debit < 0 || credit < 0 || (debit > 0) === (credit > 0) || !Number.isFinite(debit + credit)) {
      throw new Error("Each opening line must contain one positive debit or one positive credit.");
    }
    return { accountId: account.id, debit, credit, description: String(line.description || "").trim().slice(0,250) || null };
  });
  const debits = money(normalized.reduce((sum,line)=>sum+line.debit,0));
  const credits = money(normalized.reduce((sum,line)=>sum+line.credit,0));
  if (debits <= 0 || Math.abs(debits-credits) > 0.009) {
    throw new Error("Opening balances are not balanced. Total debits must equal total credits.");
  }
  const next = db.prepare("SELECT COALESCE(MAX(id),0)+1 n FROM journal_entries").get().n;
  const entryNo = "JE-" + String(next).padStart(7,"0");
  const tx = db.transaction(() => {
    const entry = db.prepare("INSERT INTO journal_entries(entry_no,entry_date,memo,source_type,source_id,created_by) VALUES(?,?,?,?,?,?)")
      .run(entryNo, entryDate, String(memo || "Approved opening balances").trim().slice(0,500), "opening_balance", 1, userId || null);
    const insertLine = db.prepare("INSERT INTO journal_lines(journal_entry_id,account_id,description,debit,credit) VALUES(?,?,?,?,?)");
    for (const line of normalized) insertLine.run(entry.lastInsertRowid,line.accountId,line.description,line.debit,line.credit);
    return entry.lastInsertRowid;
  });
  const id = tx();
  return { id, entry_no: entryNo, entry_date: entryDate, total_debits: debits, total_credits: credits };
}

function registerAccountingRoutes(app, { db, requireAuth, requireOwner, audit, todayWAT = () => { const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()); return p.find(x => x.type === "year").value + "-" + p.find(x => x.type === "month").value + "-" + p.find(x => x.type === "day").value; } }) {
  installAccountingSchema(db);

  app.get("/api/accounting/accounts", requireAuth, requireOwner, (req, res) => {
    res.json(db.prepare("SELECT * FROM accounting_accounts ORDER BY code").all());
  });

  app.post("/api/accounting/accounts", requireAuth, requireOwner, (req, res) => {
    const b = req.body || {};
    const code = String(b.code || "").trim();
    const name = String(b.name || "").trim();
    const type = String(b.account_type || "");
    const subtype = String(b.subtype || "general").trim();
    if (!/^\d{3,8}$/.test(code) || !name || !["asset","liability","equity","income","expense"].includes(type)) {
      return res.status(400).json({ error: "Enter a 3–8 digit account code, account name and valid account type." });
    }
    const normal = ["asset","expense"].includes(type) ? "debit" : "credit";
    try {
      const result = db.prepare("INSERT INTO accounting_accounts(code,name,account_type,subtype,normal_side) VALUES(?,?,?,?,?)")
        .run(code, name, type, subtype, normal);
      audit?.(req.session.user.id, "create", "accounting_account", result.lastInsertRowid, { code, name, type });
      res.status(201).json({ id: result.lastInsertRowid });
    } catch (error) {
      res.status(409).json({ error: "That account code is already in use." });
    }
  });

  app.patch("/api/accounting/accounts/:id/active", requireAuth, requireOwner, (req, res) => {
    const id = Number(req.params.id);
    const account = db.prepare("SELECT * FROM accounting_accounts WHERE id=?").get(id);
    if (!account) return res.status(404).json({ error: "Account not found." });
    if (account.system_account) return res.status(400).json({ error: "System accounts cannot be deactivated." });
    const hasEntries = db.prepare("SELECT 1 FROM journal_lines WHERE account_id=? LIMIT 1").get(id);
    if (hasEntries && req.body?.active === false) return res.status(409).json({ error: "An account with posted journal history cannot be deactivated." });
    db.prepare("UPDATE accounting_accounts SET active=? WHERE id=?").run(req.body?.active ? 1 : 0, id);
    audit?.(req.session.user.id, "change_active", "accounting_account", id, { active: !!req.body?.active });
    res.json({ ok: true });
  });

  app.post("/api/accounting/journals", requireAuth, requireOwner, (req, res) => {
    const b = req.body || {};
    const date = b.entry_date;
    const memo = String(b.memo || "").trim();
    const lines = Array.isArray(b.lines) ? b.lines : [];
    if (!validDate(date) || !memo || memo.length > 500 || lines.length < 2 || lines.length > 100) {
      return res.status(400).json({ error: "Provide a valid date, memo and between 2 and 100 journal lines." });
    }
    const normalized = [];
    for (const line of lines) {
      const accountId = Number(line.account_id);
      const debit = money(line.debit);
      const credit = money(line.credit);
      if (!Number.isInteger(accountId) || debit < 0 || credit < 0 || (debit > 0) === (credit > 0) || !Number.isFinite(debit + credit)) {
        return res.status(400).json({ error: "Each journal line must have one positive debit or one positive credit." });
      }
      const account = db.prepare("SELECT id,active FROM accounting_accounts WHERE id=?").get(accountId);
      if (!account || !account.active) return res.status(400).json({ error: "Every journal line must use an active account." });
      normalized.push({ accountId, debit, credit, description: String(line.description || "").trim().slice(0, 250) || null });
    }
    const debits = money(normalized.reduce((sum, line) => sum + line.debit, 0));
    const credits = money(normalized.reduce((sum, line) => sum + line.credit, 0));
    if (debits <= 0 || Math.abs(debits - credits) > 0.009) {
      return res.status(400).json({ error: "Journal is not balanced. Total debits must equal total credits." });
    }
    const next = db.prepare("SELECT COALESCE(MAX(id),0)+1 AS n FROM journal_entries").get().n;
    const entryNo = "JE-" + String(next).padStart(7, "0");
    const tx = db.transaction(() => {
      const entry = db.prepare("INSERT INTO journal_entries(entry_no,entry_date,memo,source_type,source_id,created_by) VALUES(?,?,?,?,?,?)")
        .run(entryNo, date, memo, String(b.source_type || "manual").slice(0, 40), Number.isInteger(Number(b.source_id)) ? Number(b.source_id) : null, req.session.user.id);
      const insertLine = db.prepare("INSERT INTO journal_lines(journal_entry_id,account_id,description,debit,credit) VALUES(?,?,?,?,?)");
      for (const line of normalized) insertLine.run(entry.lastInsertRowid, line.accountId, line.description, line.debit, line.credit);
      audit?.(req.session.user.id, "post", "journal_entry", entry.lastInsertRowid, { entry_no: entryNo, debits, credits });
      return entry.lastInsertRowid;
    });
    try {
      const id = tx();
      res.status(201).json({ id, entry_no: entryNo, total_debits: debits, total_credits: credits });
    } catch (error) {
      res.status(500).json({ error: "The journal could not be posted. No partial entry was saved." });
    }
  });

  app.get("/api/accounting/journals", requireAuth, requireOwner, (req, res) => {
    const from = req.query.from || "0001-01-01";
    const to = req.query.to || "9999-12-31";
    if (!validDate(from) || !validDate(to) || from > to) return res.status(400).json({ error: "Enter a valid date range." });
    const entries = db.prepare(`
      SELECT e.id,e.entry_no,e.entry_date,e.memo,e.source_type,e.status,e.posted_at,
        COALESCE(SUM(l.debit),0) total_debits,COALESCE(SUM(l.credit),0) total_credits
      FROM journal_entries e LEFT JOIN journal_lines l ON l.journal_entry_id=e.id
      WHERE e.entry_date BETWEEN ? AND ? GROUP BY e.id ORDER BY e.entry_date DESC,e.id DESC LIMIT 500
    `).all(from, to);
    res.json(entries);
  });

  app.get("/api/accounting/ledger/:accountId", requireAuth, requireOwner, (req, res) => {
    const id = Number(req.params.accountId);
    const account = db.prepare("SELECT * FROM accounting_accounts WHERE id=?").get(id);
    if (!account) return res.status(404).json({ error: "Account not found." });
    const from = req.query.from || "0001-01-01";
    const to = req.query.to || "9999-12-31";
    if (!validDate(from) || !validDate(to) || from > to) return res.status(400).json({ error: "Enter a valid date range." });
    const rows = db.prepare(`
      SELECT e.entry_no,e.entry_date,e.memo,l.description,l.debit,l.credit
      FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
      WHERE l.account_id=? AND e.status='posted' AND e.entry_date BETWEEN ? AND ?
      ORDER BY e.entry_date,e.id,l.id
    `).all(id, from, to);
    let balance = 0;
    const result = rows.map(row => {
      balance = money(balance + (account.normal_side === "debit" ? row.debit-row.credit : row.credit-row.debit));
      return { ...row, balance };
    });
    res.json({ account, from, to, rows: result, closing_balance: balance });
  });

  app.get("/api/accounting/trial-balance", requireAuth, requireOwner, (req, res) => {
    const asOf = req.query.as_of || todayWAT();
    if (!validDate(asOf)) return res.status(400).json({ error: "Enter a valid as-of date." });
    const rows = db.prepare(`
      SELECT a.id,a.code,a.name,a.account_type,a.normal_side,
        COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.debit ELSE 0 END),0) debits,COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.credit ELSE 0 END),0) credits
      FROM accounting_accounts a LEFT JOIN journal_lines l ON l.account_id=a.id
      LEFT JOIN journal_entries e ON e.id=l.journal_entry_id AND e.status='posted' AND e.entry_date<=?
      GROUP BY a.id ORDER BY a.code
    `).all(asOf).map(row => {
      const raw = money(row.debits-row.credits);
      return { ...row, debit_balance: Math.max(raw,0), credit_balance: Math.max(-raw,0) };
    });
    const totals = rows.reduce((sum,row)=>({debits:money(sum.debits+row.debit_balance),credits:money(sum.credits+row.credit_balance)}),{debits:0,credits:0});
    res.json({ as_of: asOf, rows, totals, balanced: Math.abs(totals.debits-totals.credits)<0.01 });
  });

  app.get("/api/accounting/profit-loss", requireAuth, requireOwner, (req, res) => {
    const from = req.query.from || todayWAT().slice(0,8) + "01";
    const to = req.query.to || todayWAT();
    if (!validDate(from) || !validDate(to) || from > to) return res.status(400).json({ error: "Enter a valid date range." });
    const rows = db.prepare(`
      SELECT a.id,a.code,a.name,a.account_type,
        COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.debit ELSE 0 END),0) debits,COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.credit ELSE 0 END),0) credits
      FROM accounting_accounts a LEFT JOIN journal_lines l ON l.account_id=a.id
      LEFT JOIN journal_entries e ON e.id=l.journal_entry_id AND e.status='posted' AND e.entry_date BETWEEN ? AND ?
      WHERE a.account_type IN ('income','expense') GROUP BY a.id ORDER BY a.code
    `).all(from,to).map(row => ({ ...row, amount: money(row.account_type==="income" ? row.credits-row.debits : row.debits-row.credits) }));
    const income = money(rows.filter(x=>x.account_type==="income").reduce((s,x)=>s+x.amount,0));
    const expenses = money(rows.filter(x=>x.account_type==="expense").reduce((s,x)=>s+x.amount,0));
    res.json({ from,to,rows,income,expenses,net_profit:money(income-expenses) });
  });

  app.get("/api/accounting/balance-sheet", requireAuth, requireOwner, (req, res) => {
    const asOf = req.query.as_of || todayWAT();
    if (!validDate(asOf)) return res.status(400).json({ error: "Enter a valid as-of date." });
    const rows = db.prepare(`
      SELECT a.id,a.code,a.name,a.account_type,
        COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.debit ELSE 0 END),0) debits,COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN l.credit ELSE 0 END),0) credits
      FROM accounting_accounts a LEFT JOIN journal_lines l ON l.account_id=a.id
      LEFT JOIN journal_entries e ON e.id=l.journal_entry_id AND e.status='posted' AND e.entry_date<=?
      WHERE a.account_type IN ('asset','liability','equity') GROUP BY a.id ORDER BY a.code
    `).all(asOf).map(row => ({ ...row, amount: money(row.account_type==="asset" ? row.debits-row.credits : row.credits-row.debits) }));
    const assets = money(rows.filter(x=>x.account_type==="asset").reduce((s,x)=>s+x.amount,0));
    const liabilities = money(rows.filter(x=>x.account_type==="liability").reduce((s,x)=>s+x.amount,0));
    const equity = money(rows.filter(x=>x.account_type==="equity").reduce((s,x)=>s+x.amount,0));
    const earnings = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN a.account_type='income' THEN l.credit-l.debit ELSE l.debit-l.credit END),0) result
      FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
      JOIN accounting_accounts a ON a.id=l.account_id
      WHERE e.status='posted' AND e.entry_date<=? AND a.account_type IN ('income','expense')
    `).get(asOf).result;
    const currentEarnings = money(earnings);
    res.json({ as_of:asOf,rows,assets,liabilities,equity, current_earnings:currentEarnings, total_equity:money(equity+currentEarnings), liabilities_and_equity:money(liabilities+equity+currentEarnings), balanced:Math.abs(assets-liabilities-equity-currentEarnings)<0.01 });
  });

  app.get("/api/accounting/cash-flow", requireAuth, requireOwner, (req, res) => {
    const from=req.query.from||new Date().toISOString().slice(0,8)+"01";
    const to=req.query.to||todayWAT();
    if(!validDate(from)||!validDate(to)||from>to)return res.status(400).json({error:"Enter a valid date range."});
    const rows=db.prepare(`
      SELECT cash.name,cash.subtype,
        SUM(CASE WHEN cash.normal_side='debit' THEN l.debit-l.credit ELSE l.credit-l.debit END) amount
      FROM journal_lines l
      JOIN journal_entries e ON e.id=l.journal_entry_id AND e.status='posted'
      JOIN accounting_accounts cash ON cash.id=l.account_id AND cash.subtype IN ('cash','bank')
      WHERE e.entry_date BETWEEN ? AND ?
      GROUP BY cash.id ORDER BY cash.code
    `).all(from,to).map(x=>({...x,amount:money(x.amount)}));
    const net=money(rows.reduce((s,x)=>s+x.amount,0));
    res.json({from,to,rows,net_change_in_cash:net,note:"Cash movement report from posted journals only; opening and closing cash balances require verified opening entries."});
  });

  app.get("/api/accounting/bank-reconciliations", requireAuth, requireOwner, (req,res) => {
    const accountId = req.query.account_id ? Number(req.query.account_id) : null;
    const rows = accountId
      ? db.prepare("SELECT r.*,b.bank_name,b.account_name FROM bank_reconciliations r JOIN bank_accounts b ON b.id=r.bank_account_id WHERE r.bank_account_id=? ORDER BY r.statement_date DESC,r.id DESC LIMIT 200").all(accountId)
      : db.prepare("SELECT r.*,b.bank_name,b.account_name FROM bank_reconciliations r JOIN bank_accounts b ON b.id=r.bank_account_id ORDER BY r.statement_date DESC,r.id DESC LIMIT 200").all();
    res.json(rows);
  });

  app.post("/api/accounting/bank-reconciliations", requireAuth, requireOwner, (req,res) => {
    const b = req.body || {};
    const accountId = Number(b.bank_account_id);
    const statementDate = b.statement_date;
    const statementBalance = Number(b.statement_balance);
    if (!Number.isInteger(accountId) || accountId <= 0 || !validDate(statementDate) || !Number.isFinite(statementBalance)) {
      return res.status(400).json({error:"Select a bank account and enter a valid statement date and balance."});
    }
    try {
      const bookBalance = bankBookBalance(db,accountId,statementDate);
      const variance = money(statementBalance-bookBalance);
      const status = Math.abs(variance) < 0.01 ? "matched" : "review";
      const result = db.prepare("INSERT INTO bank_reconciliations(bank_account_id,statement_date,statement_balance,book_balance,variance,status,notes,created_by) VALUES(?,?,?,?,?,?,?,?)")
        .run(accountId,statementDate,statementBalance,bookBalance,variance,status,String(b.notes||"").trim().slice(0,1000)||null,req.session.user.id);
      audit?.(req.session.user.id,"reconcile","bank_account",accountId,{statement_date:statementDate,statement_balance:statementBalance,book_balance:bookBalance,variance,status});
      res.status(201).json({id:result.lastInsertRowid,bank_account_id:accountId,statement_date:statementDate,statement_balance:statementBalance,book_balance:bookBalance,variance,status,note:"This reconciliation compares recorded operational movements; it does not create or alter accounting journals."});
    } catch(error) {
      if (String(error.message).includes("UNIQUE")) return res.status(409).json({error:"A reconciliation for this bank account and statement date already exists."});
      res.status(400).json({error:error.message||"Bank reconciliation could not be saved."});
    }
  });

  app.get("/api/accounting/opening-balances", requireAuth, requireOwner, (req,res) => {
    const entry = db.prepare("SELECT id,entry_no,entry_date,memo,posted_at FROM journal_entries WHERE source_type='opening_balance' LIMIT 1").get();
    const journalCount = db.prepare("SELECT COUNT(*) n FROM journal_entries").get().n;
    res.json({ configured: !!entry, entry: entry || null, has_journals: journalCount > 0, can_post: !entry && journalCount === 0 });
  });

  app.post("/api/accounting/opening-balances", requireAuth, requireOwner, (req,res) => {
    const b = req.body || {};
    try {
      const result = createOpeningBalanceJournal(db, {
        entryDate: b.entry_date,
        memo: b.memo,
        lines: b.lines,
        userId: req.session.user.id
      });
      audit?.(req.session.user.id,"post","opening_balance",result.id,{entry_no:result.entry_no,entry_date:result.entry_date,total_debits:result.total_debits});
      res.status(201).json(result);
    } catch(error) {
      res.status(409).json({error:error.message || "Opening balances could not be posted."});
    }
  });

  app.get("/api/accounting/summary", requireAuth, requireOwner, (req, res) => {
    const asOf=req.query.as_of||todayWAT();
    if(!validDate(asOf))return res.status(400).json({error:"Enter a valid as-of date."});
    const trial=db.prepare(`
      SELECT COALESCE(SUM(l.debit),0) debits,COALESCE(SUM(l.credit),0) credits
      FROM journal_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
      WHERE e.status='posted' AND e.entry_date<=?
    `).get(asOf);
    const count=db.prepare("SELECT COUNT(*) n FROM journal_entries WHERE status='posted' AND entry_date<=?").get(asOf).n;
    res.json({as_of:asOf,journal_count:count,total_debits:money(trial.debits),total_credits:money(trial.credits),balanced:Math.abs(trial.debits-trial.credits)<0.01,opening_balances_configured:!!db.prepare("SELECT 1 FROM journal_entries WHERE source_type='opening_balance' LIMIT 1").get()});
  });
}

module.exports = { installAccountingSchema, registerAccountingRoutes, postOperationalJournal, createOpeningBalanceJournal, ensureBankAccountLedgerMapping, bankBookBalance, cashAccountCode, expenseAccountCode };
