# Warkfin Business OS — Pilot acceptance and launch gates

This checklist separates automated checks from work requiring real business records, staff devices, bank statements or payment-provider credentials.

## 1. Automated host check

From the project root in Windows PowerShell 5.1:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\acceptance-check.ps1
```

The script checks health, prompts securely for the owner login, confirms the session, performs read-only GET checks against all 17 workspace APIs, and logs out. It creates only normal login/logout audit entries; it does not create test business transactions.

For a remote NetBird peer, run the same script on that peer and supply the host's private NetBird URL:

```powershell
.\scripts\acceptance-check.ps1 -BaseUrl "http://100.111.160.110:3001"
```

Use only authorised NetBird peers. Do not expose TCP 3001 publicly or configure router port forwarding.

## 2. Five-device sign-off

Run the host check locally, then on each of the four staff computers. Record device, WAT date/time, staff login identity and result. Manually verify browser layout, customer/job/payment workflows, receipt printing, logout, timestamps and reconnection. API read checks prove reachability, not full browser or workflow acceptance.

## 3. Data protection and recovery

- Confirm the daily 10:00 PM task remains Ready and new backup files are produced.
- Copy a verified backup to an external drive or other controlled location; a backup on the same laptop does not protect against laptop loss or disk failure.
- Rehearse restore against a separate copied project/database, never against the live database.
- Keep `.env`, `data/`, customer records and backups out of GitHub and public support messages.
- The current scheduled task requires the Windows account to be signed in and the laptop awake.

## 4. Accounting cutover — owner-approved figures required

Do not invent opening balances. Approve a cutover date and reconcile physical cash; each bank account and Moniepoint settlement balance; customer receivables by customer/invoice; supplier payables; inventory quantities and supportable cost; equipment/fixed assets; loans and liabilities; owner capital and retained earnings. Reconcile source records and approve a balanced opening journal. Historical transactions are not automatically backfilled. Bank statements and POS settlements still require reconciliation; current cash/bank movement reporting is not a full indirect-method cash-flow statement.

## 5. Payment provider integration

Moniepoint API/webhook integration is not enabled in this release. The owner must enable ERP integration on the actual terminal, confirm its terminal serial, obtain sandbox credentials/scopes through the official business portal, and test server-side transaction verification, webhook authenticity and duplicate handling before production. Never place API secrets in source code, chat, GitHub, browser code or logs. Until then, record POS manually and reconcile against official terminal settlement reports.

## 6. Security and permissions

- Give each staff member an individual account; never share the owner's login.
- The current role model is owner/staff, not configurable per-user permissions. Owner-only controls protect accounting, staff administration, expenses and other sensitive workspaces; staff retain access to operational functions allowed by the current role model.
- Remote access is through private NetBird. The app currently uses HTTP inside that encrypted private overlay and is not hardened for public internet exposure.
- Do not expose the app publicly. App-level HTTPS, a fuller granular permission matrix, stronger audit review and tested recovery remain security/launch work.

## 7. Go-live decision

- [ ] Host health and owner read-only acceptance check passes.
- [ ] Four staff devices each pass the remote acceptance check.
- [ ] Owner confirms each staff account and role.
- [ ] Browser workflows, receipt printing and WAT timestamps are manually checked.
- [ ] External backup copy exists and restore rehearsal succeeds on a separate copy.
- [ ] Accounting cutover figures and opening journal are approved and reconciled.
- [ ] Moniepoint manual reconciliation procedure is documented; API integration is separately tested before being relied upon.
- [ ] Owner approves remote-access and security limitations for the pilot.

**Current release classification:** operational pilot. This checklist is not a certification, audit opinion, bank reconciliation or evidence of successful tests on devices that have not run them.