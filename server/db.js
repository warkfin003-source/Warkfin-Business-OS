const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

const dbFile = path.resolve(process.env.DATABASE_FILE || "./data/warkfin.sqlite");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = new Database(dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','staff')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'job',
  default_price REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_no TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  service_id INTEGER REFERENCES services(id),
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK(status IN ('received','in_progress','ready','completed','cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK(payment_status IN ('unpaid','part_paid','paid','refunded')),
  assigned_to INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  due_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id),
  customer_id INTEGER REFERENCES customers(id),
  amount REAL NOT NULL CHECK(amount > 0),
  method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','other')),
  reference TEXT,
  received_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','other')),
  reference TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  unit TEXT NOT NULL DEFAULT 'piece',
  cost_price REAL NOT NULL DEFAULT 0 CHECK(cost_price >= 0),
  selling_price REAL NOT NULL DEFAULT 0 CHECK(selling_price >= 0),
  reorder_level REAL NOT NULL DEFAULT 0 CHECK(reorder_level >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  movement_type TEXT NOT NULL CHECK(movement_type IN ('purchase','sale','adjustment_in','adjustment_out','return')),
  quantity REAL NOT NULL CHECK(quantity > 0),
  unit_cost REAL NOT NULL DEFAULT 0,
  reference TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_no TEXT NOT NULL UNIQUE,
  supplier_id INTEGER REFERENCES suppliers(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL CHECK(quantity > 0),
  unit_cost REAL NOT NULL CHECK(unit_cost >= 0),
  total REAL NOT NULL CHECK(total >= 0),
  method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','credit','other')),
  reference TEXT,
  notes TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payment_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  amount REAL NOT NULL CHECK(amount > 0),
  reason TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','other')),
  reference TEXT,
  refunded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

/* Additive finance migrations; existing records and database file are preserved. */
db.exec(`
CREATE TABLE IF NOT EXISTS bank_accounts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, bank_name TEXT NOT NULL, account_name TEXT NOT NULL,
 account_number TEXT NOT NULL, account_type TEXT NOT NULL DEFAULT 'business',
 opening_balance REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(bank_name,account_number)
);
CREATE TABLE IF NOT EXISTS credit_sales (
 id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_no TEXT NOT NULL UNIQUE,
 customer_id INTEGER REFERENCES customers(id), description TEXT NOT NULL,
 total REAL NOT NULL CHECK(total>0), due_date TEXT, notes TEXT,
 created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS debt_payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, credit_sale_id INTEGER NOT NULL REFERENCES credit_sales(id),
 amount REAL NOT NULL CHECK(amount>0), method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','other')),
 account_id INTEGER REFERENCES bank_accounts(id), terminal_provider TEXT, terminal_id TEXT,
 reference TEXT, received_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS supplier_payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
 purchase_id INTEGER REFERENCES purchases(id),
 amount REAL NOT NULL CHECK(amount>0),
 method TEXT NOT NULL CHECK(method IN ('cash','transfer','pos','other')),
 account_id INTEGER REFERENCES bank_accounts(id),
 reference TEXT,
 notes TEXT,
 paid_by INTEGER REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS staff_shifts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id),
 opening_float REAL NOT NULL DEFAULT 0 CHECK(opening_float>=0),
 expected_cash REAL,
 counted_cash REAL,
 variance REAL,
 opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 closed_at TEXT,
 opening_note TEXT,
 closing_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments(supplier_id);
CREATE INDEX IF NOT EXISTS idx_staff_shifts_user_open ON staff_shifts(user_id,closed_at);

`);
const ensureCustomerColumn=(table,column,definition)=>{
 const cols=db.prepare(`PRAGMA table_info(${table})`).all().map(x=>x.name);
 if(!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};
ensureColumn("payments","account_id","INTEGER REFERENCES bank_accounts(id)");
ensureColumn("payments","terminal_provider","TEXT");
ensureColumn("payments","terminal_id","TEXT");
ensureColumn("payments","transaction_ref","TEXT");
ensureColumn("expenses","account_id","INTEGER REFERENCES bank_accounts(id)");
ensureColumn("purchases","account_id","INTEGER REFERENCES bank_accounts(id)");
ensureColumn("payment_refunds","account_id","INTEGER REFERENCES bank_accounts(id)");

/* Additive customer and job detail migration. Existing rows remain valid. */
const ensureCustomerColumn=(table,column,definition)=>{
 const cols=db.prepare(`PRAGMA table_info(${table})`).all().map(x=>x.name);
 if(!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};
for (const [table,column,definition] of [
 ["customers","customer_no","TEXT"],["customers","institution","TEXT"],["customers","faculty","TEXT"],
 ["customers","department","TEXT"],["customers","matric_no","TEXT"],["customers","programme","TEXT"],
 ["customers","level","TEXT"],["customers","alternate_phone","TEXT"],["jobs","job_date","TEXT"]
]) ensureCustomerColumn(table,column,definition);
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_customer_no ON customers(customer_no) WHERE customer_no IS NOT NULL AND customer_no<>''");
db.exec("CREATE INDEX IF NOT EXISTS idx_customers_matric_no ON customers(matric_no)");
db.exec("CREATE INDEX IF NOT EXISTS idx_jobs_job_date ON jobs(job_date)");
// Seed the service catalogue without overwriting existing prices or activation settings.
// INSERT OR IGNORE makes this safe for an existing database with the original 12 services.
const defaults = [
  // Existing general ICT services
  ["Black & White Printing","Printing","page",0],
  ["Colour Printing","Printing","page",0],
  ["Photocopying","Printing","copy",0],
  ["Typing & Documentation","Document Services","job",0],
  ["Typing & Printing","Document Services","job",0],
  ["Photocopy","Printing","copy",0],
  ["Online Registration Assistance","Online Services","registration",0],
  ["Scanning","Document Services","page",0],
  ["Lamination","Document Services","sheet",0],
  ["Graphic Design","Design","job",0],
  ["Internet Browsing","Internet","hour",0],
  ["Computer Training","Training","session",0],
  ["Passport Photograph","Photography","set",0],
  ["Other ICT Service","Other","job",0],

  // UNICAL and university services
  ["UNICAL Post UTME Registration/Screening","UNICAL Services","registration",0],
  ["UNICAL School Fee Payment (Freshers & Returning Students)","UNICAL Services","transaction",0],
  ["UNICAL School Fee Reprint","UNICAL Services","document",0],
  ["UNICAL Sundry Payments","UNICAL Services","transaction",0],
  ["UNICAL Admission PIN & Letter","UNICAL Services","service",0],
  ["UNICAL Acceptance Fee Payments","UNICAL Services","transaction",0],
  ["UNICAL O'Level Result Verification","UNICAL Services","verification",0],
  ["UNICAL Profile Creation & Online Screening/Registration","UNICAL Services","registration",0],
  ["EDC Business Plan","UNICAL Services","document",0],
  ["EDC/GST/ENT Registration","UNICAL Services","registration",0],
  ["GSS/GST Registration","UNICAL Services","registration",0],

  // JAMB and NYSC services
  ["JAMB Change of Institution/Course","JAMB Services","registration",0],
  ["JAMB Result Slip","JAMB Services","document",0],
  ["JAMB Admission Letter","JAMB Services","document",0],
  ["NYSC NERD Registration","NYSC Services","registration",0],
  ["NYSC Mobilisation","NYSC Services","registration",0],
  ["NYSC Call-up Letter & Camp Documents","NYSC Services","document",0],

  // Academic and professional services
  ["Research & Project Work","Academic Services","project",0],
  ["Assignments & Term Paper","Academic Services","document",0],
  ["Group Work & Presentation","Academic Services","project",0],
  ["Book & Chapter Review","Academic Services","document",0],
  ["Data Analysis & Management","Academic Services","job",0],
  ["IT/SIWES Registration","Academic Services","registration",0],
  ["Official Letters","Document Services","document",0],
  ["Binding Work","Document Services","copy",0],
  ["Professional CV","Professional Services","document",0],

  // General document and ICT services
  ["NIN Slip/ID Card","General ICT Services","document",0],
  ["WAEC & NECO Scratch Cards","General ICT Services","item",0],
  ["Scanning & Sending","Document Services","job",0],
  ["And Other Registrations","Online Services","registration",0]
];
const insertService = db.prepare(
  "INSERT OR IGNORE INTO services (name, category, unit, default_price) VALUES (?, ?, ?, ?)"
);
const seedServices = db.transaction(rows => rows.forEach(row => insertService.run(...row)));
seedServices(defaults);

if (process.env.BOOTSTRAP_OWNER_EMAIL && process.env.BOOTSTRAP_OWNER_PASSWORD) {
  const exists = db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get();
  if (!exists) {
    const hash = bcrypt.hashSync(process.env.BOOTSTRAP_OWNER_PASSWORD, 12);
    db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'owner')")
      .run(process.env.BOOTSTRAP_OWNER_NAME || "Warkfin Owner", process.env.BOOTSTRAP_OWNER_EMAIL, hash);
    console.log("Bootstrap owner account created. Change the initial password before live use.");
  }
}

module.exports = db;
