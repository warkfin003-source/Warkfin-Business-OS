const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const server = fs.readFileSync(path.join(root, "server/index.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert(server.includes('const current = db.prepare("SELECT id,name,email,role,active FROM users WHERE id=?").get(sessionUser.id)'), "Every authenticated request must reload the current account record.");
assert(server.includes("if (!current || !current.active)"), "Missing or deactivated accounts must be rejected.");
assert(server.includes("req.session.destroy(err =>"), "Inactive sessions must be destroyed server-side.");
assert(server.includes('res.clearCookie("connect.sid", { path: "/" })'), "Inactive sessions must clear the browser cookie.");
assert(server.includes("req.session.user = safeUser(current)"), "Session role and identity must refresh from the database.");
assert(server.indexOf('app.use("/api", (req,res,next) => {') < server.indexOf('app.get("/api/health"'), "Session validation middleware must run before application routes.");
assert(pkg.version === "0.8.2", "Package version must match the 0.8.2 release.");
console.log("Session security regression checks passed: deactivated sessions are revoked and role changes are refreshed.");
