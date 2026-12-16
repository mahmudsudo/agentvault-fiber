# AgentVault

**The financial control plane for autonomous AI agents.** Agents can request Fiber payments, but a deterministic policy layer—not an LLM—checks spending limits before the server asks a Fiber node to execute the payment.

## Current implementation

- React dashboard served by the Node API in production.
- Official `@ckb-ccc/fiber` JavaScript SDK integration for node health, invoice creation, invoice parsing, payment submission and payment-status polling.
- Invoice payer flow: the server parses the Fiber invoice and checks its currency and encoded amount against the requested amount before evaluating policy.
- Deterministic checks for vault pause state, positive amount, per-payment ceiling, daily budget and optional recipient allowlist.
- Bearer-token protection for invoice creation, payments and pause/resume controls. Mutations fail closed when `API_ACCESS_TOKEN` is missing or shorter than 24 characters.
- CORS origin allowlist, request-body limit and a basic per-IP mutation rate limit.
- Idempotency-key duplicate protection within the running process. Concurrent requests using the same key are reserved while the payment is being checked.
- A payment is only reported as successful and counted as spend when Fiber returns `Success`. `Created` and `Inflight` are explicitly treated as pending.

## Important prototype limitations

This is a hackathon prototype, not audited custody software. The policy, activity ledger, rate-limit counters and idempotency records are currently held in process memory and reset when the server restarts. The demo uses one operator token, not scoped per-agent credentials. The recipient string is an agent label supplied by the caller; it is not yet cryptographically bound to the invoice payee. Human approval workflows, durable PostgreSQL storage, multi-tenant isolation, signed agent credentials and production-grade distributed rate limiting remain future work.

Do not use this prototype to custody production funds. Never give an LLM a wallet private key. Fiber itself is the payment-channel network; AgentVault's policy and ledger are application-layer controls, not Fiber smart-contract custody.

## Local development

Use Node.js 22+.

1. Copy `.env.example` to `.env`.
2. Generate a unique token, for example `openssl rand -hex 32`, and set it as `API_ACCESS_TOKEN`.
3. Set `FIBER_RPC_URL` to your private Fiber node RPC endpoint. The SDK docs use `http://127.0.0.1:8227` as the local example.
4. Run `npm install`, then `npm run dev`.

Vite dashboard: http://localhost:5173. API: http://localhost:8787. Paste the same local API token into the operator authorization field in the dashboard. The token is held in page memory only; it is not built into the frontend bundle.

## Fiber integration and real-payment requirements

See the [Fiber JavaScript SDK guide](https://www.fiber.world/docs/build/sdk/js) and [Fiber node repository](https://github.com/nervosnetwork/fiber).

A hosted dashboard does not mean Fiber payments are live. A real payment requires:
- a running Fiber node reachable by the API server;
- CKB connectivity and a configured testnet node;
- a connected peer and a channel in `ChannelReady` state;
- sufficient channel liquidity and a valid, unexpired invoice from a second Fiber identity.

The Fiber RPC endpoint must remain private and must never be exposed to browser JavaScript or committed to GitHub. Run the Fiber node separately with persistent storage and appropriate network access.

## API

- `GET /api/health`
- `GET /api/fiber/status`
- `GET /api/dashboard`
- `GET /api/payments/:paymentHash` (Bearer token required; refreshes payment state from Fiber)
- `POST /api/vault/pause`
- `POST /api/invoices`
- `POST /api/payments`

All POST routes require `Authorization: Bearer <API_ACCESS_TOKEN>`.

Create invoice:

```json
{"amountShannons":"100000000","description":"Agent service"}
```

Pay invoice:

```json
{"invoice":"fibt1...","amount":100000000,"recipient":"demo-agent","idempotencyKey":"unique-key-123"}
```

The amount is in shannons and must exactly match the amount encoded in the invoice. Only CKB-denominated `Fibt` invoices are accepted by this demo flow.

## CI and deployment

GitHub Actions runs `npm install`, `npm run typecheck`, `npm run build` and `npm test` on Node.js 22.

Render blueprint settings:
- Build: `npm install && npm run build`
- Start: `npm start`
- Health check: `/api/health`

Configure `FIBER_RPC_URL`, `API_ACCESS_TOKEN` and `CORS_ORIGIN` as Render environment variables. Set `CORS_ORIGIN` to the exact deployed dashboard origin. Keep the Fiber node on a separate persistent host or private network; do not run it on an ephemeral web-service filesystem.

## Product roadmap

1. Add PostgreSQL-backed policy, ledger and atomic idempotency records.
2. Replace the shared operator token with scoped, revocable agent credentials.
3. Add configurable human approval thresholds and auditable approval events.
4. Bind agent identities and recipient permissions to verified Fiber invoice payee identities.
5. Add integration tests against two real Fiber testnet nodes and publish a reproducible payment demo.

## Disclaimer

AgentVault is experimental, unaudited software. It is not endorsed, operated or audited by Nervos or Fiber. Use testnet funds only until the system has undergone independent security review.
