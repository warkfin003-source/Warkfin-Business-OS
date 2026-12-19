# Moniepoint POS integration — implementation plan and owner prerequisites

## Current status

Warkfin Business OS v0.9.0 now includes a server-only Moniepoint client, owner-only API-key introspection and owner-only transaction outcome lookup by merchant reference. It does not yet initiate terminal payments or consume webhooks. Do not describe the integration as production-complete.

## Verified API contract baseline

Official documentation: https://docs.pos.moniepoint.com/

The official documentation currently describes:
- API base URL: https://api.pos.moniepoint.com.
- Bearer API-key authentication.
- GET /v1/introspect (and paginated /v2/introspect) to verify key validity, environment, business scope and granted scopes.
- POST /v1/transactions for pushing a transaction to a POS terminal.
- GET /v1/transactions/merchants/{merchantReference} for retrieving transaction outcome.
- Unique merchantReference values are required; documented transaction scopes include transaction:push and transaction:read.
- Webhook subscription configuration requires a secure HTTPS callback URL. The documented event catalogue includes V1_POS_TRANSACTION.

The exact request/response schema, webhook authentication mechanism and terminal identifiers must be checked against the live official API reference and the business's granted scopes before enabling a production route.

## Implemented in v0.9.0

- Reads credentials only from host environment variables; the API key is never returned to the browser.
- Calls GET /v1/introspect and validates API_KEY authentication, configured SANDBOX/PRODUCTION environment, optional business ID and granted scopes.
- Calls GET /v1/transactions/merchants/{merchantReference} only when transaction:read is granted.
- Owner-only routes: GET /api/moniepoint/status and GET /api/moniepoint/transactions/:merchantReference.
- Automated tests cover environment mismatch, wrong business, missing scope, encoded merchant references and server-side authorization header handling.

Transaction push and webhook receipt remain deliberately disabled until the complete request/response schema and webhook authentication requirements are verified against the provider contract and the merchant sandbox is configured.

## Owner prerequisites

1. Enable ERP integration in the Moniepoint business portal and on the actual POS terminal.
2. Confirm the actual terminal serial from the portal/device. Do not assume a merchant label or other terminal identifier is the API terminalSerial.
3. Create sandbox credentials and verify the introspection response lists the intended business, sandbox environment and required scopes.
4. Store API key and webhook secret only in local environment variables or a secrets manager on the HP host. Never commit secrets, paste them into chat, place them in browser code or log Authorization headers.
5. Provide a public HTTPS callback endpoint through an approved deployment/tunnel design. NetBird-only HTTP is not a valid public webhook callback.

## Required application design

- Server-only Moniepoint client; never call the provider directly from React/browser code.
- Environment-controlled sandbox/production base URL and credentials.
- Startup/configuration health check using introspection; fail closed if the environment/business/scope is wrong.
- Unique merchant reference generated and persisted before pushing a payment request.
- Store pending/accepted/failed/unknown states separately from a completed payment record.
- Verify final transaction status server-side by merchant reference; do not treat a successful push response as proof of payment.
- Webhook authentication and replay protection based on the exact official contract.
- Idempotent webhook processing and a unique provider transaction/reference constraint.
- Amount, currency, business and terminal identity validation before recording a payment.
- Timeout/retry handling that avoids duplicate charges; reconcile uncertain requests by querying status before retrying.
- Audit trail for request IDs, state transitions and reconciliation, with secrets and sensitive card data excluded.
- Manual POS fallback remains available until sandbox and production sign-off.

## Acceptance tests before production

- Valid sandbox introspection; reject invalid key, wrong business, wrong environment or missing scope.
- Successful transaction push and independently verified successful terminal outcome.
- Declined, cancelled, expired, timed-out and unknown transaction outcomes.
- Duplicate merchant reference rejection and idempotent webhook replay.
- Invalid webhook authentication and malformed payload rejection.
- Amount/terminal/business mismatch rejection.
- Network interruption and safe status-reconciliation recovery.
- Daily settlement report reconciles to recorded POS receipts and bank deposits.

**A sandbox API key, the authorised business ID, actual terminal serial and granted scopes are still required to validate the connection on the HP host. Transaction initiation and webhook acceptance remain external gates.**
