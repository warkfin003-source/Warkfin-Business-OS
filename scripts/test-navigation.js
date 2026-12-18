const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(root, "client/src/App.jsx"), "utf8");
const server = fs.readFileSync(path.join(root, "server/index.js"), "utf8") + fs.readFileSync(path.join(root, "server/accounting.js"), "utf8");

const expected = {
  Overview: "/dashboard",
  "Jobs & Services": "/jobs",
  Services: "/services",
  Customers: "/customers",
  Payments: "/payments",
  "Cash Shifts": "/shifts",
  "Banks & Accounts": "/bank-accounts",
  Debtors: "/debts",
  Inventory: "/inventory",
  Suppliers: "/suppliers",
  Purchases: "/purchases",
  Refunds: "/refunds",
  Cashbook: "/cashbook",
  Expenses: "/expenses",
  Staff: "/staff",
  Reports: "/reports/daily",
  Accounting: "/accounting/summary"
};

for (const [label, endpoint] of Object.entries(expected)) {
  const key = label.includes(" ") ? JSON.stringify(label) : label;
  assert(app.includes(`${key}:${JSON.stringify(endpoint)}`), `Navigation loader is missing ${label} -> ${endpoint}`);
  const apiPath = "/api" + endpoint;
  assert(server.includes(`"${apiPath}"`) || server.includes(`'${apiPath}'`), `Backend route is missing for ${label}: ${apiPath}`);
}
assert(app.includes("setPageError") && app.includes("setPageLoading"), "Navigation loading/error state is missing");
assert(app.includes(">Retry</button>"), "Navigation retry control is missing");
console.log(`Navigation regression checks passed for ${Object.keys(expected).length} workspace sections.`);

assert(app.includes("const asList=value=>"), "Defensive API-list normalizer is missing");
assert(app.includes("function Table({headers,rows}){headers=asList(headers);rows=asList(rows).map(row=>asList(row));"), "Table renderer must guard malformed list payloads");
assert(app.includes("function JobTable({rows,full=false,onStatusChange}){rows=asList(rows);"), "Job table must guard malformed list payloads");
assert(app.includes('api("/services").then(v=>setServices(asList(v)))'), "Modal service options must normalize API lists");
console.log("Defensive list-rendering regression checks passed.");

assert(app.includes("Log out") && app.includes("async function signOut()"), "Visible logout action and logout handler are required");
assert(app.includes('timeZone:"Africa/Lagos"'), "Operational timestamps must be formatted in West Africa Time");
assert(app.includes('["due_at","Expected completion date & time (WAT)","datetime-local"]'), "Jobs must capture an expected completion time");
assert(app.includes("toWATISOString(payload.due_at)"), "Job due timestamps must be stored as WAT-aware UTC timestamps");
assert(app.includes("Received: {dateTime(x.created_at)}"), "Job lists must show received timestamps");
console.log("Logout and West Africa Time regression checks passed.");

assert(server.includes('const todayWAT =') && server.includes('+1 hour'), 'Operational business-day reports must use West Africa Time');
assert(server.includes('registerAccountingRoutes(app, { db, requireAuth, requireOwner, audit, todayWAT })'), 'Accounting routes must share the WAT date provider');
console.log('West Africa business-day regression checks passed.');
