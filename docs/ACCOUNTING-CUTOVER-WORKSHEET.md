# Warkfin Business OS — Accounting cutover worksheet

**Purpose:** collect verified balances for an owner-approved accounting start date. This worksheet is not an accounting entry and does not change the database. Do not estimate missing values or use this as a substitute for source documents.

## A. Cutover approval

| Field | Owner entry |
|---|---|
| Proposed accounting cutover date (YYYY-MM-DD) | |
| Date the balances were physically/independently verified | |
| Prepared by | |
| Reviewed/approved by | |
| Supporting documents folder/reference | |
| Accounting adviser/reviewer, if any | |

## B. Assets at cutover

| Asset category | Account code | Source / account / item reference | Verified amount (NGN) | Evidence reference | Verified by |
|---|---:|---|---:|---|---|
| Physical cash counted | 1000 | Cash count sheet | | | |
| Moniepoint/POS settlement clearing | 1010 | Terminal settlement report | | | |
| Bank account 1 | 1020 | Bank name + account suffix | | | |
| Additional bank accounts | 1020 | One row per account | | | |
| Customer receivables | 1100 | Attach customer/invoice schedule | | | |
| Inventory | 1200 | Attach SKU quantity and cost schedule | | | |
| Equipment and computers | 1500 | Asset register / purchase evidence | | | |
| Other verified assets | | Describe | | | |

## C. Liabilities at cutover

| Liability category | Account code | Source / supplier / lender reference | Verified amount (NGN) | Evidence reference | Verified by |
|---|---:|---|---:|---|---|
| Supplier payables | 2000 | Attach supplier/invoice schedule | | | |
| Loans payable | 2100 | Lender statement/agreement | | | |
| Other liabilities | | Describe | | | |

## D. Equity and reconciliation

| Equity category | Account code | Verified amount (NGN) | Evidence / calculation |
|---|---:|---:|---|
| Owner capital | 3000 | | |
| Owner drawings (debit balance where applicable) | 3100 | | |
| Retained earnings / accumulated results | 3200 | | |

**Opening journal control:** total opening debits must equal total opening credits. Assets, liabilities and equity must be supported by the detailed schedules above. Do not plug an unexplained difference into retained earnings; investigate it and obtain approval.

## E. Required subsidiary schedules

### Customer receivables

One row per unpaid customer invoice: customer ID/name, invoice/job reference, original amount, amount paid, balance due, due date, source record and evidence.

### Supplier payables

One row per unpaid supplier invoice: supplier ID/name, purchase reference, original amount, amount settled, balance due, due date, source record and evidence.

### Inventory valuation

One row per SKU: product ID/SKU, product name, counted quantity, unit of measure, supported unit cost, extended cost, count date, counter and evidence. Separate damaged/obsolete/consigned stock. Do not use selling price as inventory cost.

### Bank and POS reconciliation

One row per bank/settlement account: statement/terminal closing balance, outstanding deposits, outstanding withdrawals/fees, book balance, reconciling items and evidence reference.

## F. Approval checklist

- [ ] Cash physically counted and signed.
- [ ] Each bank account reconciled to a statement.
- [ ] Moniepoint settlement balance reconciled to terminal and bank reports.
- [ ] Customer balances agree to customer/invoice detail.
- [ ] Supplier balances agree to supplier/invoice detail.
- [ ] Inventory quantities counted and costs supported.
- [ ] Fixed assets and liabilities supported by records.
- [ ] Difference investigated; no balancing figure invented.
- [ ] Opening journal debits equal credits.
- [ ] Owner approves the cutover date and final schedules.

**Important:** Existing operational records are not automatically backfilled into the ledger. Posting opening balances and migrating historical transactions are separate controlled activities. Preserve the original operational records and all source evidence.


## Application controls available in v0.9.0

- Each registered bank account is assigned its own chart-of-accounts subledger account for new transfer postings.
- The owner can save a dated statement comparison through `POST /api/accounting/bank-reconciliations`. It records statement balance, recorded operational book balance, variance and matched/review status. It does not create a journal or auto-adjust the ledger.
- The owner can inspect whether an opening-balance journal exists through `GET /api/accounting/opening-balances` and submit approved lines through `POST /api/accounting/opening-balances`.
- Opening lines accept only active asset, liability and equity accounts, must balance, and can be posted only once. The endpoint refuses to post if any journal entry already exists. If operational journals have already been created, historical reconciliation/cutover must be completed first; do not bypass this safeguard.
