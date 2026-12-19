require("dotenv").config();
const path = require("path");
const express = require("express");
const session = require("express-session");

const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const db = require("./db");
const SQLiteSessionStore = require("./session-store");
const { registerAccountingRoutes, postOperationalJournal, cashAccountCode, expenseAccountCode, ensureBankAccountLedgerMapping } = require("./accounting");
const { registerMoniepointRoutes } = require("./moniepoint");

const app = express();
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || "0.0.0.0";
const isProd = process.env.NODE_ENV === "production";
const secureSessionCookie = process.env.SESSION_COOKIE_SECURE === "true";
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
const todayWAT = () => { const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()); return p.find(x => x.type === "year").value + "-" + p.find(x => x.type === "month").value + "-" + p.find(x => x.type === "day").value; };

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.includes("REPLACE")) {
  console.error("Set a strong SESSION_SECRET in .env before running.");
  process.exit(1);
}

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(session({
  store: new SQLiteSessionStore(),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "strict", secure: secureSessionCookie, maxAge: 8 * 60 * 60 * 1000 }
}));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const safeUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: !!u.active });
// Re-check account status and role on every request. This immediately revokes
// sessions after an owner disables an account and prevents stale role privileges.
app.use("/api", (req,res,next) => {
  const sessionUser = req.session?.user;
  if (!sessionUser) return next();
  const current = db.prepare("SELECT id,name,email,role,active FROM users WHERE id=?").get(sessionUser.id);
  if (!current || !current.active) {
    return req.session.destroy(err => {
      res.clearCookie("connect.sid", { path: "/" });
      if (err) return res.status(500).json({ error: "Could not end inactive session." });
      return res.status(401).json({ error: "Your account is inactive. Contact the owner." });
    });
  }
  // Reflect a changed role/name/email without requiring a fresh login.
  req.session.user = safeUser(current);
  next();
});
const requireAuth = (req,res,next) => req.session.user ? next() : res.status(401).json({error:"Please sign in."});
const requireOwner = (req,res,next) => req.session.user?.role === "owner" ? next() : res.status(403).json({error:"Owner permission required."});
const audit = (userId, action, entity, entityId, details={}) =>
  db.prepare("INSERT INTO audit_logs (user_id,action,entity,entity_id,details) VALUES (?,?,?,?,?)")
    .run(userId, action, entity, entityId || null, JSON.stringify(details));

app.get("/api/health", (req,res) => res.json({ok:true, app:"Warkfin Business OS", version:"0.9.0"}));

app.post("/api/auth/login", loginLimiter, (req,res) => {
  const {email,password} = req.body || {};
  if (!email || !password) return res.status(400).json({error:"Email and password are required."});
  const user = db.prepare("SELECT * FROM users WHERE email=? AND active=1").get(String(email).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) return res.status(401).json({error:"Invalid login details."});
  req.session.regenerate(err => {
    if (err) return res.status(500).json({error:"Could not start a secure session."});
    req.session.user = safeUser(user);
    audit(user.id,"login","session",null,{});
    res.json({user:safeUser(user)});
  });
});
app.post("/api/auth/logout", requireAuth, (req,res) => {
  const id=req.session.user.id;
  audit(id,"logout","session",null,{});
  req.session.destroy(err=>{if(err)return res.status(500).json({error:"Could not end your session. Please try again."});res.clearCookie("connect.sid",{path:"/"});res.json({ok:true});});
});
app.get("/api/auth/me", requireAuth, (req,res)=>res.json({user:req.session.user}));
app.post("/api/auth/change-password", requireAuth, (req,res)=>{
  const {current_password,new_password}=req.body||{};
  if(!current_password||!new_password||String(new_password).length<12) return res.status(400).json({error:"Enter your current password and a new password of at least 12 characters."});
  const user=db.prepare("SELECT password_hash FROM users WHERE id=? AND active=1").get(req.session.user.id);
  if(!user||!bcrypt.compareSync(String(current_password),user.password_hash)) return res.status(401).json({error:"Current password is incorrect."});
  const hash=bcrypt.hashSync(String(new_password),12);
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hash,req.session.user.id);
  audit(req.session.user.id,"change_password","user",req.session.user.id,{});
  res.json({ok:true});
});

app.get("/api/dashboard", requireAuth, (req,res) => {
  const today = todayWAT();
  const sales = db.prepare("SELECT COALESCE((SELECT SUM(amount) FROM payments WHERE date(created_at,'+1 hour')=?),0)-COALESCE((SELECT SUM(amount) FROM payment_refunds WHERE date(created_at,'+1 hour')=?),0)+COALESCE((SELECT SUM(amount) FROM debt_payments WHERE date(created_at,'+1 hour')=?),0) total").get(today,today,today).total;
  const expenses = db.prepare("SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE date(created_at,'+1 hour')=?").get(today).total;
  const jobs = db.prepare("SELECT COUNT(*) n FROM jobs WHERE date(created_at,'+1 hour')=?").get(today).n;
  const pending = db.prepare("SELECT COUNT(*) n FROM jobs WHERE status IN ('received','in_progress','ready')").get().n;
  const staff = db.prepare("SELECT COUNT(*) n FROM users WHERE role='staff' AND active=1").get().n;
  const recent = db.prepare(`SELECT j.id,j.job_no,j.description,j.total,j.status,j.payment_status,j.created_at,j.due_at,
    c.name customer,u.name staff FROM jobs j LEFT JOIN customers c ON c.id=j.customer_id
    LEFT JOIN users u ON u.id=j.assigned_to ORDER BY j.id DESC LIMIT 8`).all();
  res.json({today:{sales,expenses,net:sales-expenses,jobs,pending,staff},recent});
});

app.get("/api/services", requireAuth, (req,res)=>res.json(db.prepare(req.session.user.role === "owner" ? "SELECT * FROM services ORDER BY category,name" : "SELECT * FROM services WHERE active=1 ORDER BY category,name").all()));
app.post("/api/services", requireOwner, (req,res)=>{
  const {name,category,unit="job",default_price=0}=req.body||{};
  if(!name||!category) return res.status(400).json({error:"Service name and category are required."});
  try {
    const r=db.prepare("INSERT INTO services(name,category,unit,default_price) VALUES(?,?,?,?)").run(name.trim(),category.trim(),unit,Math.max(0,Number(default_price)||0));
    audit(req.session.user.id,"create","service",r.lastInsertRowid,{name});
    res.status(201).json({id:r.lastInsertRowid});
  } catch(e){res.status(409).json({error:"That service already exists."});}
});

app.patch("/api/services/:id", requireAuth, requireOwner, (req,res)=>{
  const {name,category,unit="job",default_price=0,active=true}=req.body||{};
  const price=Number(default_price);
  if(!name?.trim()||!category?.trim()||!Number.isFinite(price)||price<0) return res.status(400).json({error:"Enter a service name, category and valid non-negative price."});
  const result=db.prepare("UPDATE services SET name=?,category=?,unit=?,default_price=?,active=? WHERE id=?")
    .run(name.trim(),category.trim(),unit.trim()||"job",price,active?1:0,Number(req.params.id));
  if(!result.changes) return res.status(404).json({error:"Service not found."});
  audit(req.session.user.id,"update","service",Number(req.params.id),{name:name.trim(),default_price:price,active:!!active});
  res.json({ok:true});
});

app.get("/api/customers", requireAuth, (req,res)=>res.json(db.prepare("SELECT * FROM customers ORDER BY id DESC LIMIT 1000").all()));
app.post("/api/customers", requireAuth, (req,res)=>{
 const b=req.body||{}, name=String(b.name||"").trim(), phone=String(b.phone||"").trim(), email=String(b.email||"").trim();
 if(!name) return res.status(400).json({error:"Customer name is required."});
 if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Enter a valid customer email address."});
 const customerNo=String(b.customer_no||"").trim()||null;
 try {
  const r=db.prepare("INSERT INTO customers(name,phone,email,notes,created_by,customer_no,institution,faculty,department,matric_no,programme,level,alternate_phone) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(name,phone,email,String(b.notes||"").trim(),req.session.user.id,customerNo,String(b.institution||"").trim(),String(b.faculty||"").trim(),String(b.department||"").trim(),String(b.matric_no||"").trim(),String(b.programme||"").trim(),String(b.level||"").trim(),String(b.alternate_phone||"").trim());
  audit(req.session.user.id,"create","customer",r.lastInsertRowid,{name,customer_no:customerNo,matric_no:b.matric_no||null}); res.status(201).json({id:r.lastInsertRowid});
 } catch(e) { res.status(409).json({error:"Customer reference number already exists or customer could not be saved."}); }
});
app.get("/api/jobs", requireAuth, (req,res)=>{
 const rows=db.prepare("SELECT j.*,c.name customer,c.phone phone,c.email customer_email,c.customer_no,c.matric_no,c.faculty,c.department,c.institution,s.name service,u.name assigned_staff FROM jobs j LEFT JOIN customers c ON c.id=j.customer_id LEFT JOIN services s ON s.id=j.service_id LEFT JOIN users u ON u.id=j.assigned_to ORDER BY COALESCE(j.job_date,date(j.created_at,'+1 hour')) DESC,j.id DESC LIMIT 1000").all(); res.json(rows);
});
app.post("/api/jobs", requireAuth, (req,res)=>{
 const b=req.body||{}; if(!b.description?.trim()) return res.status(400).json({error:"Describe the customer job."});
 const qty=Number(b.quantity??1), price=Number(b.unit_price??0);
 if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(price)||price<0) return res.status(400).json({error:"Enter a valid quantity and non-negative unit price."});
 if(b.customer_id&&!db.prepare("SELECT id FROM customers WHERE id=?").get(Number(b.customer_id))) return res.status(400).json({error:"Selected customer does not exist."});
 const total=qty*price, jobDate=String(b.job_date||todayWAT());
 if(!/^\d{4}-\d{2}-\d{2}$/.test(jobDate)) return res.status(400).json({error:"Enter a valid job date."});
 const next=db.prepare("SELECT COALESCE(MAX(id),0)+1 n FROM jobs").get().n, jobNo="WIC-"+jobDate.slice(0,4)+"-"+String(next).padStart(5,"0");
 const assigned=(req.session.user.role==="owner" && b.assigned_to) ? Number(b.assigned_to) : req.session.user.id;
 const r=db.prepare("INSERT INTO jobs(job_no,customer_id,service_id,description,quantity,unit_price,total,assigned_to,created_by,due_at,job_date) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(jobNo,b.customer_id||null,b.service_id||null,b.description.trim(),qty,price,total,assigned,req.session.user.id,b.due_at||null,jobDate);
 audit(req.session.user.id,"create","job",r.lastInsertRowid,{jobNo,total,job_date:jobDate}); res.status(201).json({id:r.lastInsertRowid,job_no:jobNo,total,job_date:jobDate});
});
app.post("/api/payments", requireAuth, (req,res)=>{
  const b=req.body||{}, job_id=b.job_id, amount=b.amount, method=b.method||"cash", reference=b.reference||"";
  const value=Number(amount), accountId=b.account_id?Number(b.account_id):null;
  if(!Number.isFinite(value)||value<=0) return res.status(400).json({error:"Enter a valid payment amount."});
  if(!["cash","transfer","pos","other"].includes(method)) return res.status(400).json({error:"Invalid payment method."});
  if(["transfer","pos"].includes(method)&&!accountId) return res.status(400).json({error:"Select the receiving bank account or POS settlement account."});
  if(accountId&&!db.prepare("SELECT id FROM bank_accounts WHERE id=? AND active=1").get(accountId)) return res.status(400).json({error:"Selected bank account is unavailable."});
  const job=job_id?db.prepare("SELECT * FROM jobs WHERE id=?").get(job_id):null;
  if(job_id&&!job) return res.status(404).json({error:"Job not found."});
  const tx=db.transaction(()=>{
    const r=db.prepare("INSERT INTO payments(job_id,customer_id,amount,method,reference,received_by,account_id,terminal_provider,terminal_id,transaction_ref) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(job?.id||null,job?.customer_id||null,value,method,reference,req.session.user.id,accountId,(b.terminal_provider||(method==="pos"?"Moniepoint":null)),b.terminal_id||null,b.transaction_ref||reference||null);
    postOperationalJournal(db, {
      sourceType:"payment", sourceId:r.lastInsertRowid, userId:req.session.user.id,
      memo:"Customer payment" + (job ? " for " + job.job_no : ""),
      lines:[
        {code:cashAccountCode(method,accountId,db),debit:value,description:"Customer receipt"},
        {code:"4000",credit:value,description:"Service revenue received"}
      ]
    });
    if(job){
      const paid=db.prepare("SELECT COALESCE((SELECT SUM(amount) FROM payments WHERE job_id=?),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments p ON p.id=r.payment_id WHERE p.job_id=?),0) n").get(job.id,job.id).n;
      if(paid > job.total + 0.0001) throw new Error("Payment exceeds the remaining job balance.");
      const state=paid>=job.total?"paid":paid>0?"part_paid":"unpaid";
      db.prepare("UPDATE jobs SET payment_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(state,job.id);
    }
    audit(req.session.user.id,"record_payment","payment",r.lastInsertRowid,{job_id:job?.id||null,amount:value,method,account_id:accountId,terminal_provider:b.terminal_provider||null});
    return r.lastInsertRowid;
  });
  try { res.status(201).json({id:tx()}); } catch(e) { res.status(400).json({error:e.message || "Could not record payment."}); }
});
app.get("/api/payments", requireAuth, (req,res)=>res.json(db.prepare(`SELECT p.*,j.job_no,c.name customer,u.name received_by_name,a.bank_name,a.account_name,a.account_number FROM payments p LEFT JOIN jobs j ON j.id=p.job_id LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=p.received_by LEFT JOIN bank_accounts a ON a.id=p.account_id ORDER BY p.id DESC LIMIT 500`).all()));

app.post("/api/expenses", requireAuth, requireOwner, (req,res)=>{
 const b=req.body||{}, {description,category,amount,method="cash",reference=""}=b;
 const value=Number(amount), accountId=b.account_id?Number(b.account_id):null;
 if(!description?.trim()||!category?.trim()||!Number.isFinite(value)||value<=0)return res.status(400).json({error:"Description, category and valid amount are required."});
 if(!["cash","transfer","pos","other"].includes(method))return res.status(400).json({error:"Invalid payment method."});
 if(["transfer","pos"].includes(method)&&!accountId)return res.status(400).json({error:"Select the bank account used to pay this expense or POS charge."});
 const tx=db.transaction(()=>{
  const r=db.prepare("INSERT INTO expenses(description,category,amount,method,reference,recorded_by,account_id) VALUES(?,?,?,?,?,?,?)").run(description.trim(),category.trim(),value,method,reference,req.session.user.id,accountId);
  postOperationalJournal(db,{sourceType:"expense",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Expense: "+description.trim(),lines:[
   {code:expenseAccountCode(category),debit:value,description:category.trim()},
   {code:cashAccountCode(method,accountId,db),credit:value,description:"Expense payment"}
  ]});
  audit(req.session.user.id,"record_expense","expense",r.lastInsertRowid,{amount:value,category,method,account_id:accountId});
  return r.lastInsertRowid;
 });
 try{res.status(201).json({id:tx()});}catch(e){res.status(400).json({error:e.message||"Could not record expense."});}
});
app.get("/api/expenses", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`SELECT e.*,u.name recorded_by_name FROM expenses e
  LEFT JOIN users u ON u.id=e.recorded_by ORDER BY e.id DESC LIMIT 500`).all()));


// Inventory, supplier, purchasing and cashbook modules (owner-controlled).
app.get("/api/inventory", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`
  SELECT p.*, COALESCE(SUM(CASE WHEN m.movement_type IN ('purchase','adjustment_in','return') THEN m.quantity
    WHEN m.movement_type IN ('sale','adjustment_out') THEN -m.quantity ELSE 0 END),0) stock
  FROM products p LEFT JOIN stock_movements m ON m.product_id=p.id GROUP BY p.id ORDER BY p.name`).all()));
app.post("/api/inventory", requireAuth, requireOwner, (req,res)=>{
  const b=req.body||{}; const cost=Number(b.cost_price||0), selling=Number(b.selling_price||0), reorder=Number(b.reorder_level||0);
  if(!b.name?.trim()||![cost,selling,reorder].every(Number.isFinite)||Math.min(cost,selling,reorder)<0) return res.status(400).json({error:"Enter a product name and valid non-negative prices and reorder level."});
  try { const r=db.prepare("INSERT INTO products(sku,name,category,unit,cost_price,selling_price,reorder_level) VALUES(?,?,?,?,?,?,?)").run(b.sku?.trim()||null,b.name.trim(),b.category?.trim()||"General",b.unit?.trim()||"piece",cost,selling,reorder); audit(req.session.user.id,"create","product",r.lastInsertRowid,{name:b.name}); res.status(201).json({id:r.lastInsertRowid}); }
  catch(e){res.status(409).json({error:"Product SKU already exists or product could not be saved."});}
});
app.post("/api/inventory/:id/adjust", requireAuth, requireOwner, (req,res)=>{
  const b=req.body||{}, qty=Number(b.quantity), direction=b.direction;
  if(!Number.isFinite(qty)||qty<=0||!['in','out'].includes(direction)) return res.status(400).json({error:"Enter a positive quantity and choose stock in or stock out."});
  const product=db.prepare("SELECT id FROM products WHERE id=? AND active=1").get(req.params.id); if(!product) return res.status(404).json({error:"Product not found."});
  const current=db.prepare(`SELECT COALESCE(SUM(CASE WHEN movement_type IN ('purchase','adjustment_in','return') THEN quantity WHEN movement_type IN ('sale','adjustment_out') THEN -quantity ELSE 0 END),0) stock FROM stock_movements WHERE product_id=?`).get(product.id).stock;
  if(direction==='out' && qty>current) return res.status(400).json({error:"Stock adjustment cannot make inventory negative."});
  const r=db.prepare("INSERT INTO stock_movements(product_id,movement_type,quantity,reference,notes,created_by) VALUES(?,?,?,?,?,?)").run(product.id,direction==='in'?'adjustment_in':'adjustment_out',qty,b.reference||null,b.notes||null,req.session.user.id);
  audit(req.session.user.id,"stock_adjustment","product",product.id,{direction,quantity:qty}); res.status(201).json({id:r.lastInsertRowid});
});
app.get("/api/stock-movements", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`SELECT m.*,p.name product,u.name staff FROM stock_movements m JOIN products p ON p.id=m.product_id LEFT JOIN users u ON u.id=m.created_by ORDER BY m.id DESC LIMIT 500`).all()));
app.get("/api/suppliers", requireAuth, requireOwner, (req,res)=>res.json(db.prepare("SELECT s.*,COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id=s.id AND p.method='credit'),0) credit_purchases,COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id=s.id),0) settled,COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id=s.id AND p.method='credit'),0)-COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id=s.id),0) balance FROM suppliers s ORDER BY s.name").all()));
app.post("/api/suppliers", requireAuth, requireOwner, (req,res)=>{
 const b=req.body||{}; if(!b.name?.trim()) return res.status(400).json({error:"Supplier name is required."});
 const r=db.prepare("INSERT INTO suppliers(name,phone,email,address,notes) VALUES(?,?,?,?,?)").run(b.name.trim(),b.phone||"",b.email||"",b.address||"",b.notes||""); audit(req.session.user.id,"create","supplier",r.lastInsertRowid,{name:b.name}); res.status(201).json({id:r.lastInsertRowid});
});
app.get("/api/purchases", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`SELECT x.*,s.name supplier,p.name product,u.name recorded_by_name FROM purchases x LEFT JOIN suppliers s ON s.id=x.supplier_id JOIN products p ON p.id=x.product_id LEFT JOIN users u ON u.id=x.recorded_by ORDER BY x.id DESC LIMIT 500`).all()));
app.post("/api/purchases", requireAuth, requireOwner, (req,res)=>{
 const b=req.body||{},qty=Number(b.quantity),cost=Number(b.unit_cost),method=b.method||"cash",accountId=b.account_id?Number(b.account_id):null;
 if(!b.product_id||!Number.isFinite(qty)||qty<=0||!Number.isFinite(cost)||cost<0||!["cash","transfer","pos","credit","other"].includes(method))return res.status(400).json({error:"Select a product and enter a valid quantity, unit cost and payment method."});
 if(["transfer","pos"].includes(method)&&!accountId)return res.status(400).json({error:"Select the bank account or POS settlement account used for this purchase."});
 if(method==="credit"&&!b.supplier_id)return res.status(400).json({error:"Select the supplier when recording a credit purchase."});
 const product=db.prepare("SELECT id FROM products WHERE id=? AND active=1").get(b.product_id);if(!product)return res.status(404).json({error:"Product not found."});
 const total=qty*cost,next=db.prepare("SELECT COALESCE(MAX(id),0)+1 n FROM purchases").get().n,no="PUR-"+new Date().getFullYear()+"-"+String(next).padStart(5,"0");
 const tx=db.transaction(()=>{const r=db.prepare("INSERT INTO purchases(purchase_no,supplier_id,product_id,quantity,unit_cost,total,method,reference,notes,recorded_by,account_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(no,b.supplier_id||null,product.id,qty,cost,total,method,b.reference||null,b.notes||null,req.session.user.id,accountId);if(total>0)postOperationalJournal(db,{sourceType:"purchase",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Inventory purchase "+no,lines:[
 {code:"1200",debit:total,description:"Inventory purchased"},
 {code:method==="credit"?"2000":cashAccountCode(method,accountId,db),credit:total,description:method==="credit"?"Supplier payable":"Purchase payment"}
]});db.prepare("INSERT INTO stock_movements(product_id,movement_type,quantity,unit_cost,reference,notes,created_by) VALUES(?,'purchase',?,?,?,?,?)").run(product.id,qty,cost,no,b.notes||null,req.session.user.id);db.prepare("UPDATE products SET cost_price=? WHERE id=?").run(cost,product.id);audit(req.session.user.id,"record_purchase","purchase",r.lastInsertRowid,{purchase_no:no,total,quantity:qty,method,account_id:accountId});return r.lastInsertRowid;});
 res.status(201).json({id:tx(),purchase_no:no,total});
});

/* Supplier accounts payable: settlements reduce outstanding credit purchases. */
app.post("/api/suppliers/:id/payments",requireAuth,requireOwner,(req,res)=>{
 const supplierId=Number(req.params.id),b=req.body||{},amount=Number(b.amount),method=b.method||"cash",accountId=b.account_id?Number(b.account_id):null;
 if(!Number.isInteger(supplierId)||!Number.isFinite(amount)||amount<=0||!["cash","transfer","pos","other"].includes(method))return res.status(400).json({error:"Select a supplier and enter a valid settlement amount and payment channel."});
 if(["transfer","pos"].includes(method)&&!accountId)return res.status(400).json({error:"Select the bank account or POS settlement account."});
 const supplier=db.prepare("SELECT id FROM suppliers WHERE id=?").get(supplierId);if(!supplier)return res.status(404).json({error:"Supplier not found."});
 const outstanding=db.prepare("SELECT COALESCE((SELECT SUM(total) FROM purchases WHERE supplier_id=? AND method='credit'),0)-COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_id=?),0) balance").get(supplierId,supplierId).balance;
 if(amount>outstanding+0.009)return res.status(400).json({error:"Settlement exceeds the supplier's outstanding credit balance."});
 const tx=db.transaction(()=>{
  const r=db.prepare("INSERT INTO supplier_payments(supplier_id,amount,method,account_id,reference,notes,paid_by) VALUES(?,?,?,?,?,?,?)").run(supplierId,amount,method,accountId,b.reference||null,b.notes||null,req.session.user.id);
  postOperationalJournal(db,{sourceType:"supplier_payment",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Supplier credit settlement",lines:[
   {code:"2000",debit:amount,description:"Reduce supplier payable"},
   {code:cashAccountCode(method,accountId,db),credit:amount,description:"Supplier settlement"}
  ]});
  audit(req.session.user.id,"settle_supplier_credit","supplier_payment",r.lastInsertRowid,{supplier_id:supplierId,amount,method,account_id:accountId});
  return r.lastInsertRowid;
 });
 try{res.status(201).json({id:tx(),balance:outstanding-amount});}catch(e){res.status(400).json({error:e.message||"Supplier settlement failed."});}
});
app.get("/api/supplier-payments",requireAuth,requireOwner,(req,res)=>res.json(db.prepare("SELECT sp.*,s.name supplier,u.name paid_by_name,a.bank_name,a.account_number FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id LEFT JOIN users u ON u.id=sp.paid_by LEFT JOIN bank_accounts a ON a.id=sp.account_id ORDER BY sp.id DESC LIMIT 500").all()));

/* Staff shift cash control. */
app.get("/api/shifts",requireAuth,(req,res)=>{
 const rows=req.session.user.role==="owner"
 ?db.prepare("SELECT sh.*,u.name staff_name FROM staff_shifts sh JOIN users u ON u.id=sh.user_id ORDER BY sh.id DESC LIMIT 200").all()
 :db.prepare("SELECT sh.*,u.name staff_name FROM staff_shifts sh JOIN users u ON u.id=sh.user_id WHERE sh.user_id=? ORDER BY sh.id DESC LIMIT 100").all(req.session.user.id);
 res.json(rows);
});
app.post("/api/shifts/start",requireAuth,(req,res)=>{
 const opening=Number(req.body?.opening_float||0);
 if(!Number.isFinite(opening)||opening<0)return res.status(400).json({error:"Enter a valid non-negative opening cash float."});
 const active=db.prepare("SELECT id FROM staff_shifts WHERE user_id=? AND closed_at IS NULL").get(req.session.user.id);
 if(active)return res.status(409).json({error:"You already have an open shift. Close it before starting another."});
 const r=db.prepare("INSERT INTO staff_shifts(user_id,opening_float,opening_note) VALUES(?,?,?)").run(req.session.user.id,opening,String(req.body?.opening_note||"").trim()||null);
 audit(req.session.user.id,"open_shift","staff_shift",r.lastInsertRowid,{opening_float:opening});
 res.status(201).json({id:r.lastInsertRowid});
});
app.post("/api/shifts/:id/close",requireAuth,(req,res)=>{
 const id=Number(req.params.id),counted=Number(req.body?.counted_cash);
 if(!Number.isInteger(id)||!Number.isFinite(counted)||counted<0)return res.status(400).json({error:"Enter a valid physical cash count."});
 const shift=db.prepare("SELECT * FROM staff_shifts WHERE id=?").get(id);
 if(!shift)return res.status(404).json({error:"Shift not found."});
 if(shift.closed_at)return res.status(409).json({error:"This shift is already closed."});
 if(req.session.user.role!=="owner"&&shift.user_id!==req.session.user.id)return res.status(403).json({error:"You can only close your own shift."});
 const sums=db.prepare("SELECT "+
  "(SELECT COALESCE(SUM(amount),0) FROM payments WHERE received_by=? AND method='cash' AND created_at>=?)+"+
  "(SELECT COALESCE(SUM(amount),0) FROM debt_payments WHERE received_by=? AND method='cash' AND created_at>=?) cash_in,"+
  "(SELECT COALESCE(SUM(amount),0) FROM expenses WHERE recorded_by=? AND method='cash' AND created_at>=?)+"+
  "(SELECT COALESCE(SUM(total),0) FROM purchases WHERE recorded_by=? AND method='cash' AND created_at>=?)+"+
  "(SELECT COALESCE(SUM(amount),0) FROM payment_refunds WHERE refunded_by=? AND method='cash' AND created_at>=?)+"+
  "(SELECT COALESCE(SUM(amount),0) FROM supplier_payments WHERE paid_by=? AND method='cash' AND created_at>=?) cash_out")
  .get(shift.user_id,shift.opened_at,shift.user_id,shift.opened_at,shift.user_id,shift.opened_at,shift.user_id,shift.opened_at,shift.user_id,shift.opened_at,shift.user_id,shift.opened_at);
 const expected=Number((shift.opening_float+sums.cash_in-sums.cash_out).toFixed(2)),variance=Number((counted-expected).toFixed(2));
 db.prepare("UPDATE staff_shifts SET expected_cash=?,counted_cash=?,variance=?,closed_at=CURRENT_TIMESTAMP,closing_note=? WHERE id=? AND closed_at IS NULL").run(expected,counted,variance,String(req.body?.closing_note||"").trim()||null,id);
 audit(req.session.user.id,"close_shift","staff_shift",id,{expected_cash:expected,counted_cash:counted,variance});
 res.json({ok:true,expected_cash:expected,counted_cash:counted,variance});
});

/* Bank accounts and customer receivables. */
app.get("/api/bank-accounts",requireAuth,(req,res)=>{
 const rows=db.prepare("SELECT a.*,a.opening_balance+COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.account_id=a.id AND p.method IN ('transfer','pos')),0)+COALESCE((SELECT SUM(d.amount) FROM debt_payments d WHERE d.account_id=a.id AND d.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.account_id=a.id AND e.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(x.total) FROM purchases x WHERE x.account_id=a.id AND x.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.account_id=a.id AND r.method IN ('transfer','pos')),0)-COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.account_id=a.id AND sp.method IN ('transfer','pos')),0) balance FROM bank_accounts a WHERE (?='owner' OR a.active=1) ORDER BY a.active DESC,a.bank_name,a.account_name").all(req.session.user.role);
 res.json(rows);
});
app.post("/api/bank-accounts",requireAuth,requireOwner,(req,res)=>{
 const b=req.body||{}, opening=Number(b.opening_balance||0);
 if(!b.bank_name?.trim()||!b.account_name?.trim()||! /^\d{10}$/.test(String(b.account_number||""))||!Number.isFinite(opening)) return res.status(400).json({error:"Enter bank name, account name, a 10-digit account number and opening balance."});
 try{
  const created=db.transaction(()=>{
   const r=db.prepare("INSERT INTO bank_accounts(bank_name,account_name,account_number,account_type,opening_balance) VALUES(?,?,?,?,?)").run(b.bank_name.trim(),b.account_name.trim(),String(b.account_number),b.account_type||"business",opening);
   const ledger=ensureBankAccountLedgerMapping(db,r.lastInsertRowid);
   return {id:r.lastInsertRowid,ledger_account_code:ledger.code};
  })();
  audit(req.session.user.id,"create","bank_account",created.id,{bank_name:b.bank_name,ledger_account_code:created.ledger_account_code});
  res.status(201).json(created);
 } catch(e){res.status(409).json({error:"That bank account is already registered or its ledger mapping could not be created."});}
});
app.patch("/api/bank-accounts/:id/active",requireAuth,requireOwner,(req,res)=>{
 const active=req.body?.active?1:0;const r=db.prepare("UPDATE bank_accounts SET active=? WHERE id=?").run(active,Number(req.params.id));
 if(!r.changes)return res.status(404).json({error:"Bank account not found."});
 audit(req.session.user.id,"change_active","bank_account",Number(req.params.id),{active:!!active});res.json({ok:true});
});
app.get("/api/debts",requireAuth,requireOwner,(req,res)=>{
 const credit=db.prepare("SELECT d.id,d.invoice_no,d.description,d.total,d.due_date,d.created_at,c.name customer,COALESCE(SUM(p.amount),0) paid,d.total-COALESCE(SUM(p.amount),0) balance,'credit_sale' source FROM credit_sales d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN debt_payments p ON p.credit_sale_id=d.id GROUP BY d.id ORDER BY d.id DESC").all();
 const jobs=db.prepare("SELECT j.id,j.job_no invoice_no,j.description,j.total,j.due_at due_date,j.created_at,c.name customer,COALESCE(SUM(p.amount),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments rp ON rp.id=r.payment_id WHERE rp.job_id=j.id),0) paid,j.total-(COALESCE(SUM(p.amount),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments rp ON rp.id=r.payment_id WHERE rp.job_id=j.id),0)) balance,'job' source FROM jobs j LEFT JOIN customers c ON c.id=j.customer_id LEFT JOIN payments p ON p.job_id=j.id WHERE j.status!='cancelled' GROUP BY j.id HAVING balance>0.009 ORDER BY j.id DESC").all();
 res.json(credit.concat(jobs).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))));
});
app.post("/api/debts",requireAuth,requireOwner,(req,res)=>{
 const b=req.body||{},total=Number(b.total);
 if(!b.description?.trim()||!Number.isFinite(total)||total<=0)return res.status(400).json({error:"Enter a description and valid debt amount."});
 const next=db.prepare("SELECT COALESCE(MAX(id),0)+1 n FROM credit_sales").get().n,invoice="CR-"+new Date().getFullYear()+"-"+String(next).padStart(5,"0");
 const tx=db.transaction(()=>{
  const r=db.prepare("INSERT INTO credit_sales(invoice_no,customer_id,description,total,due_date,notes,created_by) VALUES(?,?,?,?,?,?,?)").run(invoice,b.customer_id||null,b.description.trim(),total,b.due_date||null,b.notes||null,req.session.user.id);
  postOperationalJournal(db,{sourceType:"credit_sale",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Credit sale "+invoice,lines:[
   {code:"1100",debit:total,description:"Customer receivable"},
   {code:"4000",credit:total,description:"Service revenue on credit"}
  ]});
  audit(req.session.user.id,"create","credit_sale",r.lastInsertRowid,{invoice,total});
  return r.lastInsertRowid;
 });
 try{res.status(201).json({id:tx(),invoice_no:invoice});}catch(e){res.status(400).json({error:e.message||"Could not create credit sale."});}
});
app.post("/api/debts/:id/payments",requireAuth,requireOwner,(req,res)=>{
 const b=req.body||{},amount=Number(b.amount),method=b.method||"cash",accountId=b.account_id?Number(b.account_id):null;
 if(!Number.isFinite(amount)||amount<=0||!["cash","transfer","pos","other"].includes(method))return res.status(400).json({error:"Enter a valid amount and payment method."});
 if(["transfer","pos"].includes(method)&&!accountId)return res.status(400).json({error:"Select the receiving bank account."});
 const sale=db.prepare("SELECT * FROM credit_sales WHERE id=?").get(Number(req.params.id));if(!sale)return res.status(404).json({error:"Debt invoice not found."});
 const tx=db.transaction(()=>{const paid=db.prepare("SELECT COALESCE(SUM(amount),0) n FROM debt_payments WHERE credit_sale_id=?").get(sale.id).n;if(amount>sale.total-paid+0.00001)throw new Error("Payment exceeds the outstanding debt.");
 const r=db.prepare("INSERT INTO debt_payments(credit_sale_id,amount,method,account_id,terminal_provider,terminal_id,reference,received_by) VALUES(?,?,?,?,?,?,?,?)").run(sale.id,amount,method,accountId,(b.terminal_provider||(method==="pos"?"Moniepoint":null)),b.terminal_id||null,b.reference||null,req.session.user.id);
 postOperationalJournal(db,{sourceType:"debt_payment",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Customer debt payment "+sale.invoice_no,lines:[
  {code:cashAccountCode(method,accountId,db),debit:amount,description:"Debt payment received"},
  {code:"1100",credit:amount,description:"Reduce customer receivable"}
 ]});
 audit(req.session.user.id,"receive_debt_payment","credit_sale",sale.id,{amount,method});return r.lastInsertRowid;});
 try{res.status(201).json({id:tx()});}catch(e){res.status(400).json({error:e.message});}
});

app.get("/api/cashbook", requireAuth, requireOwner, (req,res)=>{
 const from=req.query.from||todayWAT(), to=req.query.to||from;
 const rows=db.prepare(`SELECT 'Payment' kind, p.created_at date, p.amount amount, p.method method, COALESCE(c.name,'Walk-in') || CASE WHEN a.bank_name IS NOT NULL THEN ' · '||a.bank_name||' '||a.account_number WHEN p.terminal_provider IS NOT NULL THEN ' · '||p.terminal_provider||' '||COALESCE(p.terminal_id,'') ELSE '' END description, p.id ref_id FROM payments p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN bank_accounts a ON a.id=p.account_id WHERE date(p.created_at,'+1 hour') BETWEEN ? AND ?
 UNION ALL SELECT 'Expense',e.created_at,-e.amount,e.method,e.description,e.id FROM expenses e WHERE date(e.created_at,'+1 hour') BETWEEN ? AND ?
 UNION ALL SELECT 'Purchase',x.created_at,-x.total,x.method,COALESCE(pr.name,'Stock purchase'),x.id FROM purchases x LEFT JOIN products pr ON pr.id=x.product_id WHERE date(x.created_at,'+1 hour') BETWEEN ? AND ? AND x.method!='credit'
 UNION ALL SELECT 'Refund',r.created_at,-r.amount,r.method,r.reason,r.id FROM payment_refunds r WHERE date(r.created_at,'+1 hour') BETWEEN ? AND ? UNION ALL SELECT 'Debt payment',d.created_at,d.amount,d.method,cs.invoice_no,d.id FROM debt_payments d JOIN credit_sales cs ON cs.id=d.credit_sale_id WHERE date(d.created_at,'+1 hour') BETWEEN ? AND ? UNION ALL SELECT 'Supplier settlement',sp.created_at,-sp.amount,sp.method,s.name,sp.id FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id WHERE date(sp.created_at,'+1 hour') BETWEEN ? AND ? ORDER BY date DESC`).all(from,to,from,to,from,to,from,to,from,to,from,to);
 res.json({from,to,rows,totals:{inflows:rows.filter(x=>x.amount>0).reduce((a,x)=>a+x.amount,0),outflows:-rows.filter(x=>x.amount<0).reduce((a,x)=>a+x.amount,0),net:rows.reduce((a,x)=>a+x.amount,0)}});
});
app.get("/api/refundable-payments", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`SELECT p.id,p.amount,p.created_at,p.method,COALESCE(c.name,'Walk-in') customer,COALESCE(j.job_no,'') job_no,p.amount-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id=p.id),0) refundable FROM payments p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN jobs j ON j.id=p.job_id WHERE p.amount>COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id=p.id),0) ORDER BY p.id DESC`).all()));
app.post("/api/refunds", requireAuth, requireOwner, (req,res)=>{
 const b=req.body||{},amount=Number(b.amount),method=b.method||"cash",accountId=b.account_id?Number(b.account_id):null;
 if(!b.payment_id||!Number.isFinite(amount)||amount<=0||!b.reason?.trim()||!["cash","transfer","pos","other"].includes(method))return res.status(400).json({error:"Select a payment, enter a valid refund amount and reason."});
 if(["transfer","pos"].includes(method)&&!accountId)return res.status(400).json({error:"Select the bank account or POS settlement account used for this refund."});
 const payment=db.prepare("SELECT * FROM payments WHERE id=?").get(b.payment_id);if(!payment)return res.status(404).json({error:"Payment not found."});
 const tx=db.transaction(()=>{const refunded=db.prepare("SELECT COALESCE(SUM(amount),0) total FROM payment_refunds WHERE payment_id=?").get(payment.id).total;if(amount>payment.amount-refunded+0.00001)throw new Error("Refund exceeds the remaining refundable amount.");const r=db.prepare("INSERT INTO payment_refunds(payment_id,amount,reason,method,reference,refunded_by,account_id) VALUES(?,?,?,?,?,?,?)").run(payment.id,amount,b.reason.trim(),method,b.reference||null,req.session.user.id,accountId);postOperationalJournal(db,{sourceType:"refund",sourceId:r.lastInsertRowid,userId:req.session.user.id,memo:"Customer refund for payment "+payment.id,lines:[
 {code:"4000",debit:amount,description:"Reverse service revenue for refund"},
 {code:cashAccountCode(method,accountId,db),credit:amount,description:"Refund paid"}
]});if(payment.job_id){const paid=db.prepare("SELECT COALESCE(SUM(p.amount),0)-COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments p2 ON p2.id=r.payment_id WHERE p2.job_id=?),0) paid FROM payments p WHERE p.job_id=?").get(payment.job_id,payment.job_id).paid;const job=db.prepare("SELECT total FROM jobs WHERE id=?").get(payment.job_id);db.prepare("UPDATE jobs SET payment_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(paid<=0?"unpaid":paid>=job.total?"paid":"part_paid",payment.job_id);}audit(req.session.user.id,"refund_payment","payment",payment.id,{refund_id:r.lastInsertRowid,amount,reason:b.reason,account_id:accountId});return r.lastInsertRowid;});
 try{res.status(201).json({id:tx()});}catch(e){res.status(400).json({error:e.message||"Refund failed."});}
});
app.get("/api/refunds", requireAuth, requireOwner, (req,res)=>res.json(db.prepare(`SELECT r.*,p.id payment_id,c.name customer,u.name refunded_by_name FROM payment_refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=r.refunded_by ORDER BY r.id DESC`).all()));

app.get("/api/staff", requireAuth, requireOwner, (req,res)=>res.json(db.prepare("SELECT id,name,email,role,active,created_at FROM users ORDER BY id").all()));
app.post("/api/staff", requireAuth, requireOwner, (req,res)=>{
  const {name,email,password,role="staff"}=req.body||{};
  if(!name?.trim()||!email?.trim()||!password||password.length<12) return res.status(400).json({error:"Name, email and a password of at least 12 characters are required."});
  if(!["staff","owner"].includes(role)) return res.status(400).json({error:"Invalid role."});
  try{
    const hash=bcrypt.hashSync(password,12);
    const r=db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)").run(name.trim(),email.trim(),hash,role);
    audit(req.session.user.id,"create","user",r.lastInsertRowid,{email,role});
    res.status(201).json({id:r.lastInsertRowid});
  }catch(e){res.status(409).json({error:"An account with that email already exists."});}
});
app.patch("/api/staff/:id/active", requireAuth, requireOwner, (req,res)=>{
  const id=Number(req.params.id), active=req.body?.active?1:0;
  if(!Number.isInteger(id)) return res.status(400).json({error:"Invalid staff account."});
  if(id===req.session.user.id) return res.status(400).json({error:"You cannot deactivate your own account."});
  const target=db.prepare("SELECT id,role FROM users WHERE id=?").get(id);
  if(!target) return res.status(404).json({error:"Staff account not found."});
  if(target.role==="owner" && active===0) return res.status(403).json({error:"Owner accounts cannot be disabled from the staff screen."});
  db.prepare("UPDATE users SET active=? WHERE id=?").run(active,id);
  audit(req.session.user.id,"change_active","user",id,{active:!!active});
  res.json({ok:true});
});

app.get("/api/reports/summary", requireAuth, requireOwner, (req,res)=>{
  const from=req.query.from||todayWAT();
  const to=req.query.to||from;
  const income=db.prepare("SELECT COALESCE((SELECT SUM(amount) FROM payments WHERE date(created_at,'+1 hour') BETWEEN ? AND ?),0)-COALESCE((SELECT SUM(amount) FROM payment_refunds WHERE date(created_at,'+1 hour') BETWEEN ? AND ?),0)+COALESCE((SELECT SUM(amount) FROM debt_payments WHERE date(created_at,'+1 hour') BETWEEN ? AND ?),0) total,(SELECT COUNT(*) FROM payments WHERE date(created_at,'+1 hour') BETWEEN ? AND ?) count").get(from,to,from,to,from,to,from,to);
  const expenses=db.prepare("SELECT COALESCE(SUM(amount),0) total,COUNT(*) count FROM expenses WHERE date(created_at,'+1 hour') BETWEEN ? AND ?").get(from,to);
  const jobs=db.prepare("SELECT COUNT(*) count,COALESCE(SUM(total),0) value FROM jobs WHERE date(created_at,'+1 hour') BETWEEN ? AND ?").get(from,to);
  const outstanding=db.prepare("SELECT COALESCE((SELECT SUM(j.total-COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.job_id=j.id),0)+COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments p2 ON p2.id=r.payment_id WHERE p2.job_id=j.id),0)) FROM jobs j WHERE j.status!='cancelled'),0)+COALESCE((SELECT SUM(d.total-COALESCE((SELECT SUM(p.amount) FROM debt_payments p WHERE p.credit_sale_id=d.id),0)) FROM credit_sales d),0) total").get().total;
  res.json({from,to,income,expenses,net:income.total-expenses.total,jobs,outstanding});
});

app.get("/api/reports/daily", requireAuth, requireOwner, (req,res)=>{
  const from=req.query.from||todayWAT();
  const to=req.query.to||from;
  const payments=db.prepare("SELECT date(created_at,'+1 hour') day,method,SUM(amount) amount,COUNT(*) count FROM (SELECT created_at,method,amount FROM payments UNION ALL SELECT created_at,method,amount FROM debt_payments) WHERE date(created_at,'+1 hour') BETWEEN ? AND ? GROUP BY day,method ORDER BY day").all(from,to);
  const costs=db.prepare("SELECT date(created_at,'+1 hour') day,category,SUM(amount) amount FROM expenses WHERE date(created_at,'+1 hour') BETWEEN ? AND ? GROUP BY day,category ORDER BY day").all(from,to);
  const jobs=db.prepare("SELECT status,COUNT(*) count,SUM(total) value FROM jobs WHERE date(created_at,'+1 hour') BETWEEN ? AND ? GROUP BY status").all(from,to);
  res.json({from,to,payments,expenses:costs,jobs});
});

registerAccountingRoutes(app, { db, requireAuth, requireOwner, audit, todayWAT });
registerMoniepointRoutes(app, { requireAuth, requireOwner });

if (isProd) {
  const dist = path.resolve("./dist");
  app.use(express.static(dist));
  app.get("*", (req,res,next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(dist,"index.html"));
  });
}
app.use((err,req,res,next)=>{ console.error(err); res.status(500).json({error:"Unexpected server error."}); });
app.listen(PORT,HOST,()=>console.log(`Warkfin Business OS API listening on http://${HOST}:${PORT}`));

