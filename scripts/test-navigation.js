const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(root, "client/src/App.jsx"), "utf8");
const server = fs.readFileSync(path.join(root, "server/index.js"), "utf8");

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
  Reports: "/reports/daily"
};

for (const [label, endpoint] of Object.entries(expected)) {
  const key = /^[A-Za-z_$][\\w$]*$/.test(label) ? label : JSON.stringify(label);\n  assert(app.includes(`${key}:${JSON.stringify(endpoint)}`), `Navigation loader is missing ${label} -> ${endpoint}`);
  const route = endpoint.replace(/^\//, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert(server.includes(`"/api/${endpoint.replace(/^\//, "")}"`) || server.includes(`'/api/${endpoint.replace(/^\//, "")}'`) || server.includes(`"/api${endpoint}"`) || server.includes(`'/api${endpoint}'`), `Backend route is missing for ${label}: ${endpoint}`);
}
assert(app.includes("setPageError") && app.includes("setPageLoading"), "Navigation loading/error state is missing");
assert(app.includes("Retry</button>") || app.includes(">Retry</button>"), "Navigation retry control is missing");
console.log(`Navigation regression checks passed for ${Object.keys(expected).length} workspace sections.`);
