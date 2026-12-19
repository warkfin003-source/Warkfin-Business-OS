# Warkfin Business OS — Launch readiness and device acceptance

This document distinguishes automated evidence from actions that require staff devices, owner-approved source records or payment-provider access. Protect the live HP `.env` and `data/warkfin.sqlite`. Apply new source code only after creating and verifying an online database backup; never replace the live database or configuration with repository files.

## 1. Host acceptance

On the HP host, run the owner acceptance check from the project root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\acceptance-check.ps1 -ExpectedRole owner -BaseUrl "http://127.0.0.1:3001"
```

The owner run checks health, owner sign-in, session handling, all owner-authorised workspace GET APIs, including accounting cutover, bank reconciliation and Moniepoint status and logout. It creates login/logout audit entries only; it does not create business transactions.

## 2. Staff-device acceptance (no owner password sharing)

On each staff computer, connect to the authorised NetBird network and first run the network-only check: 

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\peer-network-check.ps1
```

Then run the role-specific API check:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\acceptance-check.ps1 -ExpectedRole staff -BaseUrl "http://100.111.160.110:3001"
```

Use that staff member's own email and password. The staff run checks health, staff sign-in, session handling, the operational GET APIs currently authorised to staff, and logout. Owner-only accounting, staff administration, expenses, inventory and other restricted APIs are intentionally excluded. Never share the owner's credentials with staff.

Record each device name, staff account, WAT date/time, NetBird status, result counts and any error. This read-only test proves network reachability and API access; it does not prove that a physical browser, printer or complete workflow works.

## 3. Manual staff workflow

Using approved test records and the staff member's own account, verify:
- Customer registration and lookup.
- Job creation, assignment, expected completion date/time and status updates.
- Payment recording using the approved payment method and account mapping.
- Receipt preview, physical printer output and browser Save as PDF.
- Shift opening float, closing cash count and variance.
- Logout and subsequent login.
- Correct WAT display and reconnect after a temporary network interruption.

Use clearly labelled test records and reverse/remove them only through supported application workflows. Do not use real customer or financial data for development testing without owner approval.

## 4. Backup and recovery

- Run `npm.cmd run backup` and confirm the backup is integrity-checked.
- Keep at least one additional copy outside the HP laptop (external drive or separately controlled storage).
- Restore only into a separate copied project/database during rehearsal. Never use the live database for a rehearsal.
- The restore utility now validates required Warkfin tables, checkpoints WAL before creating the safety copy, stages and validates the incoming backup, preserves the pre-restore database and rolls back if installation fails.
- A full disaster-recovery rehearsal still requires owner/staff confirmation of the external backup location and a separately prepared test environment.

## 5. Security status and required controls

- Individual staff accounts are required; do not share owner credentials.
- Current permissions are owner/staff roles, not a configurable per-user permission matrix.
- Remote access is private NetBird only. Do not expose TCP 3001 publicly or configure router port forwarding.
- The current host serves HTTP over the encrypted private overlay; app-level HTTPS is not yet configured. Do not use this deployment as a public internet service.
- The server now supports explicit HTTPS cookie configuration: set SESSION_COOKIE_SECURE=true and TRUST_PROXY=true only when a trusted reverse proxy terminates TLS. Do not enable these flags for the current plain-HTTP host.
- The session cookie is HTTP-only and SameSite strict; its Secure flag remains false for the current HTTP deployment. A TLS deployment must configure HTTPS and secure cookies together.
- Content Security Policy is currently disabled in Helmet; enabling a strict policy requires a frontend compatibility audit first.
- Review staff account activation/deactivation, password changes, login rate limits, session revocation and audit logs before pilot use.

## 6. Accounting cutover — owner-approved source data required

No opening balances or historical journals may be invented. Before relying on formal reports, approve a cutover date and reconcile:
- Physical cash counted at cutover.
- Each bank account balance against its statement.
- Moniepoint unsettled/settled amounts against terminal and bank reports.
- Customer receivables by customer and invoice.
- Supplier payables by supplier and purchase.
- Inventory quantity and supported unit cost by SKU.
- Equipment/computers/furniture and accumulated depreciation, if applicable.
- Loans, taxes and other liabilities.
- Owner capital and retained earnings.

Then prepare and approve balanced opening journals and reconcile subledgers to the general ledger. Historical operational records are not automatically backfilled. Inventory cost-of-goods-sold and job revenue recognition policy require owner/accounting review before official financial statements are used.

## 7. Moniepoint integration prerequisites

The application currently records POS transactions manually; the Moniepoint API is not connected. Before implementation can be tested against the real terminal:
1. Enable ERP integration in the official Moniepoint business portal and terminal configuration.
2. Confirm the actual terminal serial number; do not assume the merchant/terminal identifier already supplied is the API serial.
3. Create sandbox credentials and confirm transaction/webhook scopes.
4. Configure secrets locally on the HP in environment variables, never in GitHub, source code, chat, browser JavaScript or logs.
5. Test transaction initiation, server-side status verification, webhook signature/authenticity, idempotency, timeout/retry handling and reconciliation before production activation.

Until then, continue manual POS recording and reconcile it against official terminal settlement reports.

## 8. Go-live sign-off

- [ ] HP host and owner acceptance check pass.
- [ ] Each of four staff devices passes the staff acceptance check using its own account.
- [ ] Manual customer, job, payment, receipt, shift and logout workflows pass.
- [ ] External backup copy exists and a separate-environment restore rehearsal passes.
- [ ] Security limitations and remote access are reviewed and accepted by the owner.
- [ ] Accounting cutover figures are sourced, reconciled and approved.
- [ ] Moniepoint sandbox tests pass before any production API reliance.
- [ ] Owner approves the pilot go-live decision.

**Release classification:** operational pilot until all relevant gates above have evidence. Passing automated tests is not a financial audit, bank reconciliation, security certification or evidence that untested devices work.


## v0.9.0 engineering additions

- Owner acceptance now includes opening-balance status, bank reconciliation history and Moniepoint connection status.
- Staff acceptance checks the operational API set and confirms owner-only accounting, finance, inventory, staff administration and Moniepoint endpoints return HTTP 403.
- Each registered bank account receives a separate general-ledger subaccount for new bank-transfer postings.
- Bank statement comparison records do not auto-adjust ledger balances; investigate and approve reconciling items separately.
- Opening balances are a one-time balanced journal restricted to balance-sheet accounts. The API refuses cutover if journals already exist.
- Moniepoint introspection and transaction lookup are implemented, but transaction push and webhooks are not enabled until sandbox credentials and the full provider request/webhook contract are validated.
