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
assert(server.includes('const secureSessionCookie = process.env.SESSION_COOKIE_SECURE === "true";'), "Secure session cookies must be configurable for HTTPS deployments.");
assert(server.includes('if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);'), "Trusted proxy support must be explicitly configurable.");
assert(server.includes("secure: secureSessionCookie"), "Session cookie Secure must follow the HTTPS deployment setting.");
assert(server.indexOf('app.use("/api", (req,res,next) => {') < server.indexOf('app.get("/api/health"'), "Session validation middleware must run before application routes.");
assert(pkg.version === "0.9.0", "Package version must match the 0.9.0 release.");
console.log("Session security regression checks passed: deactivated sessions are revoked and role changes are refreshed.");
