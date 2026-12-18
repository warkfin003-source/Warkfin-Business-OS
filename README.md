# Warkfin Business OS — v0.6.0 customer and job workflows

A local-first operations application for **Warkfin ICT Center**.

**Business identity**
- Name: Warkfin ICT Center
- Tagline: Now Made Easy @ Warkfin ICT Center — UNICAL
- Location: Malabor, Behind Hall 6 (Female Hostel), UNICAL
- WhatsApp / Call: 08166017588
- Public sign-off: Rt. Hon. Warkfin Emmanuel

## Production server startup

The production server must run with `NODE_ENV=production` so Express serves the built React frontend from `dist/`. Starting `node server/index.js` without that environment setting starts the API but does not serve the website UI, which can look like a blank page.

From PowerShell in the project directory:

```powershell
npm.cmd run build
$env:NODE_ENV = "production"
npm.cmd start
```

Keep that window open while the server is in use. To run the server in the background with logs, use `scripts\\start-server.cmd`. The host startup task installed by `scripts\\setup-lan.ps1` uses this production-mode launcher and writes logs to `logs\\server.log` and `logs\\server-error.log`.

## Existing installation and data protection

Keep the existing `.env` file and `data\\warkfin.sqlite` database. Never replace either with repository copies. Before updating source code, make a verified SQLite backup and a separate copy of `.env` and `data\\`.

## Current release status

Version 0.6.0 is an operational pilot, not a completed accounting package. It includes owner/staff access, customers, jobs, services, payments, expenses, inventory, suppliers, purchases, refunds, cashbook, staff shifts and SQLite backups. The repository's automated tests and production build must pass, followed by real browser acceptance tests on the host and staff devices.

Full double-entry accounting, historical accounting migration, granular staff permissions, bank and POS settlement reconciliation, Moniepoint API/webhook integration, and complete security/remote-access acceptance remain outstanding. Do not treat operational cashbook reports as audited profit or use the application as the sole official accounting record until those controls are completed.

## Five-computer private access

Use NetBird Cloud to connect the HP host and each staff computer to the same private network. Staff access the application at `http://<HP-NetBird-IP>:3001`. Restrict Windows Firewall TCP 3001 to the exact authorised NetBird peer IPs. Do not expose port 3001 or 5173 to the public internet and do not configure router port forwarding. The host must remain powered on, awake and connected to the internet.

## Backups

Run `npm.cmd run backup` for an online SQLite backup. Install the daily backup task with `powershell -ExecutionPolicy Bypass -File .\\scripts\\install-backup-task.ps1`. Keep an additional copy of backups on a separate external drive and test restore procedures before launch.
