# Warkfin Business OS — v0.9.0 session-revocation security hotfix

A local-first operations application for **Warkfin ICT Center**.

**Business identity**
- Name: Warkfin ICT Center
- Tagline: Now Made Easy @ Warkfin ICT Center — UNICAL
- Location: Malabor, Behind Hall 6 (Female Hostel), UNICAL
- WhatsApp / Call: 08166017588
- Public sign-off: Rt. Hon. Warkfin Emmanuel

## v0.9.0 coordinated launch-readiness release

- Every request made with an existing login session now re-checks the user's current database account status.
- When an owner deactivates a staff account, that user's existing session is destroyed on the next request and the browser cookie is cleared.
- If a user's role, name or email is changed, the session is refreshed from the current database record; stale owner privileges are not retained.
- No existing customer, job, payment or accounting history is deleted or rewritten. v0.9.0 adds bank-account mapping and reconciliation schema through additive startup migrations.
- Regression coverage checks the session guard, account-disable / role-refresh behaviour, one-time accounting opening balances and Moniepoint API credential introspection.
- Owner-only Moniepoint API-key introspection and transaction lookup endpoints; provider results are verified server-side and API keys are never returned to the browser.
- Individual general-ledger subaccounts mapped to each registered bank account; new transfer entries post to the selected bank ledger.
- Owner-only bank statement comparison records showing the statement balance, operational book balance and variance for each account.
- One-time opening-balance journal endpoint restricted to balance-sheet accounts; requires balanced, owner-approved entries and refuses duplicate or late cutover posting after journals already exist.

This is a coordinated launch-readiness release, not a substitute for HTTPS deployment, external backup recovery, verified opening figures, actual Moniepoint sandbox credentials or five-device acceptance.

## Included in this build

- React + Vite interface and Express API.
- Local SQLite database and persistent SQLite-backed login sessions.
- Owner and staff sign-in, individual staff accounts and role-based access.
- Customer records with phone, email, institution, faculty, department, matriculation/registration number, programme, level and customer reference number.
- Job tickets with selectable received date, expected completion date, customer identity, job status and staff assignment.
- Owner staff account creation, activation and deactivation controls.
- Payment recording and payment history with Cash, Bank Transfer and POS Terminal (Moniepoint) channels.
- Bank account registry with opening balances, linked settlement accounts and calculated balances.
- Bank-account attribution for transfers/POS receipts, expenses, purchases, refunds and debt collections.
- Customer credit-sale invoices, due dates, part-payments, outstanding balances and debt collection history.
- Existing unpaid job balances surfaced in the Debtors workspace.
- Printable payment receipts (browser print dialog; save as PDF is available in the browser).
- Owner-only expense recording.
- Owner-editable service names, categories, units, prices and availability.
- UNICAL, JAMB, NYSC, academic, professional and general ICT service catalogue seeded idempotently.
- Daily activity reports, a cashbook and a report-summary API.
- Inventory catalogue, stock-on-hand ledger and manual stock adjustments.
- Supplier directory and stock purchase recording (purchases automatically increase stock).
- Audited payment refunds; original payment records are retained and refund totals cannot exceed the original payment.
- Supplier credit settlement tracking with overpayment protection and bank/cashbook integration.
- Staff cash shifts with opening float, expected cash, physical cash count and variance records.
- Integrity-checked SQLite backups with configurable retention (30 days by default).
- Integrity-checked restore utility that refuses to run while the application server is active and preserves a pre-restore database copy.
- Windows Task Scheduler installer for daily 10:00 PM backups.
- SQLite online backup command.
- Responsive desktop/tablet/mobile layout.

The seeded catalogue includes the existing ICT services plus the services requested for UNICAL, JAMB, NYSC, academic work, professional documents, NIN, WAEC/NECO and other registrations. Prices start at ₦0 and must be set by the owner before use; no prices have been invented.

## v0.8.1 usability and time handling

- A clearly labelled **Log out** action is available in the desktop header and account area; logout errors are surfaced instead of silently leaving the session active.
- The workspace displays a live West Africa Time (WAT) clock on desktop.
- Job creation records the expected completion date and time in WAT; job lists show the received timestamp and expected completion timestamp.
- Operational timestamps are displayed in the Africa/Lagos time zone, regardless of the computer's configured display time zone.

## Important status

This is a **development / pilot build, not a fully completed accounting package**. The owner must test every workflow with sample data and verify backups before live business use. **Payment-channel note:** POS payments can still be recorded manually. v0.9.0 adds an owner-only Moniepoint API-key introspection and transaction-outcome lookup checker when host credentials are configured; it does not yet initiate terminal charges or process provider webhooks. Bank balances are calculated from transactions recorded in this application; they are not live bank balances and must be reconciled against bank statements and Moniepoint settlement reports.

The v0.8.0 release adds the core double-entry ledger, chart of accounts, journals, general ledger and basic financial reports. The operational posting phase adds automatic journals for new customer receipts, expenses, inventory purchases, refunds, credit sales, debt collections and supplier settlements. Historical transaction migration, outstanding-item bank reconciliation and POS settlement reconciliation, Moniepoint transaction initiation/webhooks, inventory cost-of-sales posting, payroll, tax handling, granular staff permissions, customer statements and hardened secure remote access remain outstanding. v0.9.0 adds individual bank subledger accounts for new transfer postings and statement comparison records, but these do not replace a complete reconciliation process. Supplier settlements and cash shifts are operational controls, not a replacement for a double-entry accounting ledger. Stock purchases and refunds remain operational records rather than a complete audited accounting ledger. The operating difference is not audited net profit. Continue testing with sample records and retain official source records until accounting and restore controls have been completed. Do not expose the application directly to the public internet.

Do not use it as the sole official accounting record until the remaining controls and tests have been completed. Do not expose the application directly to the public internet.

## Double-entry accounting foundation (v0.8.0)

The accounting workspace adds a separate general ledger with:
- A seeded, editable chart of accounts and account categories.
- Owner-only balanced journal posting with debit/credit validation and atomic writes.
- Journal register and per-account general ledger.
- Trial balance, profit and loss, balance sheet and cash/bank movement reports.
- Regression tests for balanced journals, account seeding, income/expense totals and the balance-sheet equation.

**Cutover limitation:** New operational transactions are posted automatically for the supported workflows: customer payments, expenses, inventory purchases, refunds, credit sales, debt payments and supplier settlements. Existing historical payments, expenses, purchases, supplier balances and receivables are not automatically converted into journal entries. Operational posting is idempotent by source record and occurs inside the source transaction. It does not invent opening balances. Before accounting reports are used for official reporting, the owner must choose a cutover date, verify cash and bank balances, receivables, payables, inventory valuation, fixed assets, loans and owner equity, then post approved opening journals and reconcile source records. Existing operational records remain untouched.

Cash/bank movement reports include only journal entries posted to accounts marked as cash or bank. They are not yet a complete indirect-method cash flow statement. This is an accounting foundation and still requires real-database migration rehearsal, historical posting rules, reconciliation, acceptance testing and independent review before live accounting use.

## Requirements

- Windows 10/11 64-bit
- Node.js 20 LTS or later (the source was previously tested by the owner with Node 26)
- 8 GB RAM minimum; 16 GB recommended
- Trusted local network for the five-computer pilot

## Install / update on Windows

1. Keep a separate copy of your existing `data` folder and `.env` file. Never replace them with files from a source ZIP.
2. Extract this project to a new folder, or back up your current source folder before replacing source files.
3. Copy your existing `.env` into the new project folder. Do not share it.
4. Open PowerShell in the project folder and run:

```powershell
npm.cmd install
npm.cmd run build
$env:NODE_ENV = "production"
npm.cmd start
```

5. Open `http://localhost:3001` on the host computer.

For development, run `npm.cmd run dev` and open `http://localhost:5173`.

## Owner login

Use the owner email and password already stored in your existing database. The bootstrap variables in `.env` create an owner only when the database has no owner; editing them later does not reset an existing password. Never delete `data/warkfin.sqlite` to fix a login issue.

## Backup

The built-in SQLite online backup command can run while the application is open. In PowerShell:

```powershell
npm.cmd run backup
```

Backups are written to `data/backups` by default. Copy backups to an external drive regularly. Keep the original database and backups safe. Restore must be performed only after stopping the server. Run `node scripts/restore.js <backup-file.sqlite>` with the selected backup path; the utility validates the file and preserves the current database before replacing it. To rehearse a real backup without downtime or touching the live database, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\recovery-rehearsal.ps1`. Install the daily Windows task by running `powershell -ExecutionPolicy Bypass -File .\\scripts\\install-backup-task.ps1` from the project folder.

## Version 0.3 modules

- Inventory: products, SKU, category, unit, cost/selling price, reorder level and stock balance. Stock balances are calculated from the movement ledger.
- Stock adjustments: owner-only stock-in / stock-out entries with reference and reason. Negative stock is blocked.
- Suppliers: supplier contact directory.
- Purchases: records supplier, product, quantity, unit cost and payment method; updates stock in one database transaction. Credit purchases are excluded from cash paid-out until supplier settlements are recorded in the Supplier Accounts Payable workflow.
- Refunds: owner-only refund records tied to original payments; cannot exceed the remaining refundable amount. Original payments are retained.
- Cashbook: receipts, expenses, purchases paid immediately and refunds, with daily totals. Cash Shifts provide expected-versus-counted physical cash reconciliation. Supplier settlements are included in the cashbook. This is still a cash movement summary, not double-entry accounting.

## Host startup and private LAN configuration

For automatic host startup and a restricted local-network firewall rule, run PowerShell as Administrator and execute:

```powershell
powershell -ExecutionPolicy Bypass -File .\\scripts\\setup-lan.ps1
```

This allows TCP 3001 only from the local subnet on Windows Private network profiles and creates a logon startup task for the current Windows account. Confirm that the network is trusted and marked Private. Never enable public-network access or router port forwarding.

## Five-computer local network pilot

- Keep the host laptop and four staff computers on the same trusted private LAN.
- Find the host IPv4 address using `ipconfig`.
- Open `http://HOST-IP:3001` from staff computers after starting production mode.
- Allow Node.js through Windows Defender Firewall only on the Private network when prompted.
- Do not configure router port forwarding or expose ports 3001/5173 to the public internet.

## Data protection

Do not store customer passwords, BVN, NIN values, passport scans or other sensitive identity documents in this starter. Use one login per staff member. Protect the host laptop and external backups. Never upload `.env`, `data/` or customer records to a public repository.


## Version 0.6.0 verification

The additive customer/job migration adds optional customer academic/contact identifiers and an explicit job date without deleting or replacing existing customer or job records. The owner can create individual staff logins from Staff Accounts and suspend or restore staff access. Existing staff passwords and owner credentials are not reset.

## Version 0.5.1 verification

The test command runs finance regression checks and workspace navigation regression checks. The navigation test verifies that all 16 workspace sections have a matching client data endpoint and backend route, and that the workspace loading/error/retry feedback remains present. This is a route-wiring regression check; it does not replace browser-based acceptance testing on the host and staff devices.

## Production-mode server startup correction

The production server must run with `NODE_ENV=production` so Express serves the built React frontend from `dist/`. Starting `node server/index.js` without that environment setting starts the API but does not serve the website UI, which can look like a blank page.

From PowerShell in the project directory:

```powershell
npm.cmd run build
$env:NODE_ENV = "production"
npm.cmd start
```

Keep that window open while the server is in use. The `scripts/start-server.cmd` launcher sets production mode and writes output to `logs/server.log` and `logs/server-error.log`. The updated `scripts/setup-lan.ps1` installs a Windows logon task that uses this launcher.

For NetBird remote access, retain a separate Windows Firewall rule restricted to the exact authorised NetBird peer IP addresses. Do not expose port 3001 or 5173 to the public internet and do not configure router port forwarding.

**Release status:** v0.6.0 remains an operational pilot, not a completed accounting package. Automated operational journal posting, historical accounting migration and reconciliation, granular staff permissions, bank/POS settlement reconciliation, Moniepoint API/webhook integration, and complete security/remote-access acceptance remain outstanding. Do not treat operational cashbook reports as audited profit or use the application as the sole official accounting record until those controls are completed.



## Launch readiness materials

- [Pilot acceptance and launch gates](docs/PILOT-ACCEPTANCE-AND-LAUNCH-GATES.md)
- [Accounting cutover worksheet](docs/ACCOUNTING-CUTOVER-WORKSHEET.md)
- [Moniepoint integration plan](docs/MONIEPOINT-INTEGRATION-PLAN.md)

For staff device checks, run `scripts/peer-network-check.ps1` followed by `scripts/acceptance-check.ps1 -ExpectedRole staff` against the HP host's private NetBird address. Staff must use their own accounts. The owner acceptance command uses `-ExpectedRole owner`. These checks are read-only except for normal login/logout audit entries.


## HTTPS deployment configuration

The session cookie remains compatible with the current private HTTP-over-NetBird pilot by default. For a deployment that terminates TLS in a trusted reverse proxy, set `SESSION_COOKIE_SECURE=true` and `TRUST_PROXY=true` in the host's local environment. Enable these only after HTTPS is correctly configured end-to-end; setting the Secure cookie flag while serving plain HTTP will prevent browsers from sending the login cookie. Never commit the host's .env file.
