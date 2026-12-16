# AgentVault

The financial control plane for autonomous AI agents. AgentVault gives agents bounded authority to request payments while deterministic policies enforce spending rules and Fiber Network executes payments.

## Implemented in this first commit
- React dashboard with Fiber node status and invoice creation.
- API using the official @ckb-ccc/fiber SDK for node health, invoice creation, invoice parsing, payment submission and status polling.
- Deterministic policy checks: pause state, positive amount, per-payment ceiling, daily budget and recipient allowlist.
- Demo activity ledger and idempotency-key check.
- Payments are only counted as spent after Fiber returns Success.

## Prototype limitations — read before demo
The ledger and policy are in-memory and reset on restart. Agent authentication, human approvals, durable database persistence, signed credentials and multi-tenant isolation are not yet implemented. The payment API is available for backend agent integration; the UI currently focuses on creating real invoices. A live payment requires a reachable Fiber node, a funded ready channel and a reachable peer. A hosted dashboard alone does not mean Fiber payment capability is live. The Fiber node is not bundled here; it needs persistent storage, CKB connectivity and network ports.

## Local development
Use Node.js 22+. Copy .env.example to .env and set FIBER_RPC_URL to your private Fiber node RPC endpoint. Run npm install then npm run dev. Dashboard: http://localhost:5173. API: http://localhost:8787.

## Fiber integration
See https://www.fiber.world/docs/build/sdk/js and https://github.com/nervosnetwork/fiber. SDK default local RPC example: http://127.0.0.1:8227. Keep RPC private; never expose it to browsers.

## API
GET /api/health · GET /api/fiber/status · GET /api/dashboard · POST /api/vault/pause · POST /api/invoices · POST /api/payments.

Invoice body: {"amountShannons":"100000000","description":"Agent service"}. Payment body: {"invoice":"...","amount":100000000,"recipient":"recipient-id","idempotencyKey":"unique-key-123"}.

## Render
Deploy as one Node web service. Build: npm install && npm run build. Start: npm start. Configure FIBER_RPC_URL, CORS_ORIGIN and secrets in Render environment settings. Deploy the Fiber node separately with persistent storage and secure private networking; do not use an ephemeral node service.

## Security
Hackathon prototype, not audited software or a custody product. Never give an LLM a wallet private key. Keep Fiber RPC private and require independent human approval before higher-risk payment flows. The application ledger is append-only in this demo process, not an on-chain immutable audit log.
