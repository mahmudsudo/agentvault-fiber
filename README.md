# AgentVault

**The financial control plane for autonomous AI agents.**

AgentVault gives software agents narrowly scoped credentials to request Fiber payments. A deterministic policy engine applies spending limits, daily budgets and approval thresholds before the payer node is asked to route a payment. Humans retain control over exceptional payments.

> Experimental hackathon software. Not audited custody infrastructure. Use testnet funds only.

## Product status

### Implemented in this repository

- React dashboard served by the Express API.
- Separate Fiber receiver and payer RPC clients. The receiver creates invoices; the payer parses and pays them.
- Fiber payment-status polling and receiver-side invoice receipt lookup after payer success.
- PostgreSQL-backed policy, agent credentials, ledger, idempotency claims and approval records in production.
- Independent, revocable agent API credentials. Only SHA-256 hashes of credentials are stored.
- Deterministic global spending policy: pause, per-payment cap, daily budget, recipient-label restriction and human-approval threshold.
- Operator approval queue for payments at or above the approval threshold. No Fiber send is issued before approval.
- Owner-only policy, agent and approval administration.
- Bearer authentication, CORS origin allowlist, bounded JSON request size and basic per-process rate limiting.
- Payment status is counted as spend only when Fiber reports `Success`.

### Not yet proven / not included

- No real two-node payment has been executed by the maintainers in this repository yet. A connected testnet setup and successful payment are required before claiming an end-to-end live demo.
- Agent recipient labels are caller-supplied labels, not cryptographically verified Fiber payee identities. Do not treat the label allowlist as a strong identity control.
- Agent limits currently inherit the global policy; independent per-agent spending ceilings and scoped recipient policies are a planned hardening step.
- The local development fallback uses volatile in-memory state. Production refuses to start without PostgreSQL.
- This is not a smart-contract vault and does not take custody of owner wallet private keys.
- Human approval is an application-level workflow; it is not a Fiber network feature.
- No production security audit, multi-tenant isolation review, or independent penetration test has been completed.

## Architecture

```text
Agent / application
   |  agent-specific Bearer credential
   v
AgentVault API
   |-- authenticate credential (stored token hash)
   |-- load global policy from PostgreSQL
   |-- reserve idempotency key in PostgreSQL
   |-- evaluate amount, budget, pause and approval threshold
   |-- wait for operator approval when required
   |
   +--> Receiver Fiber node: create invoice / verify paid invoice
   |
   +--> Payer Fiber node: parse invoice / send payment / poll status
   |
   +--> PostgreSQL: policy, agents, approvals, ledger, payment requests
```

Fiber is the actual off-chain payment rail. AgentVault's database and API implement application-layer controls; they do not alter Fiber's channel protocol or provide cryptographic custody.

## Requirements

- Node.js 22+
- PostgreSQL for production (local development may omit it)
- Two Fiber nodes for a meaningful payment demo:
  - receiver node: creates invoice and checks the invoice receipt;
  - payer node: parses and pays that invoice.
- Both nodes must be on the same CKB network, connected to peers and have channels in `ChannelReady` state with sufficient directional liquidity.
- CKB testnet funds for channel funding and fees.

Official integration guide: https://www.fiber.world/docs/build/sdk/js

## Local setup

1. Clone the repository and install dependencies. Start the included local PostgreSQL service:

   ```bash
   npm install
   npm run db:up
   cp .env.example .env
   ```

2. Generate an owner token:

   ```bash
   openssl rand -hex 32
   ```

   Set it as `API_ACCESS_TOKEN` in `.env`.

3. Set the private RPC endpoints in `.env`:

   ```dotenv
   FIBER_RECEIVER_RPC_URL=http://127.0.0.1:8227
   FIBER_PAYER_RPC_URL=http://127.0.0.1:8237
   ```

   The Fiber RPC endpoints must be reachable by the Node API server and must never be exposed to the browser or public internet. A single endpoint may be used only for a local UI smoke test; it cannot prove a two-party payment.

4. The included Compose service exposes local PostgreSQL on port 5432. The example `.env` points to it. If you do not want persistence locally, leave `DATABASE_URL` empty; only development mode supports volatile memory.

   ```dotenv
   DATABASE_URL=postgresql://agentvault:agentvault_dev_only@127.0.0.1:5432/agentvault
   DATABASE_SSL=disable
   ```

   When `DATABASE_URL` is set, AgentVault creates its tables on startup. Without it, development uses volatile memory. `NODE_ENV=production` requires PostgreSQL and startup fails closed if it is missing.

5. Start the app:

   ```bash
   npm run dev
   ```

   Vite: http://localhost:5173  
   API: http://localhost:8787

6. Paste the owner token into the dashboard. Create an agent credential and store it in that agent's secret manager. The plaintext agent token is returned only once.

## Agent API

Every agent call uses its own credential:

```bash
curl -X POST http://localhost:8787/api/payments \
  -H "Authorization: Bearer av_agent_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: your-unique-key" \
  -d '{
    "invoice": "fibt1...",
    "amount": 100000000,
    "recipient": "service-provider",
    "idempotencyKey": "your-unique-key"
  }'
```

The amount is in shannons and must exactly match the amount encoded in the Fiber invoice. Only CKB-denominated `Fibt` invoices are accepted by this payment flow.

When the amount reaches the approval threshold, the API returns `202 ApprovalRequired`. The payment is not sent until an owner approves it in the dashboard or through the owner-only approval API.

### API routes

| Method | Route | Access |
|---|---|---|
| GET | `/api/health` | Public |
| GET | `/api/fiber/status` | Public status |
| GET | `/api/dashboard` | Public, redacted |
| POST | `/api/invoices` | Owner or agent |
| POST | `/api/payments` | Owner or agent |
| GET | `/api/payments/:paymentHash` | Owner or agent |
| GET / PUT | `/api/policy` | Owner |
| GET / POST / DELETE | `/api/agents` | Owner |
| GET | `/api/approvals` | Owner |
| POST | `/api/approvals/:id/approve` | Owner |
| POST | `/api/approvals/:id/reject` | Owner |
| POST | `/api/vault/pause` | Owner |

Owner routes require `Authorization: Bearer <API_ACCESS_TOKEN>`. Agent credentials are scoped to payment and invoice routes; they cannot change policy, provision credentials or approve payments.

See [FIBER_NODE_SETUP.md](./FIBER_NODE_SETUP.md) for native node configuration, private RPC, testnet funding and channel setup details.\n\n## Two-node Fiber demo

The SDK's documented two-party flow uses separate Fiber SDK clients: Bob creates an invoice and Alice pays it. A channel must reach `ChannelReady` before routing. The API maps this to:

1. Set `FIBER_RECEIVER_RPC_URL` to Bob's node.
2. Set `FIBER_PAYER_RPC_URL` to Alice's node.
3. Ensure both nodes are on testnet, peer-connected and funded with ready channel liquidity.
4. Configure `FIBER_RECEIVER_P2P_ADDRESS` and `FIBER_RECEIVER_PUBKEY` from the receiver node's peer details.
5. Start AgentVault and verify both node statuses in the dashboard.
6. Run `npm run fiber:channel` to connect the payer to the receiver, open the channel, accept it from the receiver, and wait for `ChannelReady` on both sides. This operation spends testnet CKB for channel funding.
7. Create a small invoice from the receiver node.
8. Create an agent credential and submit the invoice from the payer side.
9. Run `npm run fiber:smoke` (with `API_ACCESS_TOKEN` set in the environment) to exercise invoice creation, payer routing, payer status and receiver-side `Paid` receipt.
10. Repeat with a payment above the approval threshold; verify no payment is submitted until owner approval.

The API can create invoices and submit payments. The channel setup helper automates the documented peer/connect/open/accept sequence, but it cannot provision CKB funds or guarantee route liquidity. Both node wallets must already be funded and configured.

## Deployment

The included `render.yaml` declares:
- Node web service;
- Render PostgreSQL database;
- database connection via Render's `fromDatabase.connectionString`;
- owner API token generated by Render;
- private receiver and payer RPC endpoint values supplied by the operator.

Deploy by connecting this repository to Render and applying the Blueprint. Then set `FIBER_RECEIVER_RPC_URL` and `FIBER_PAYER_RPC_URL` to reachable private endpoints for your own Fiber nodes. Set `CORS_ORIGIN` to the actual hosted app origin if it differs from the default. The app intentionally will not start in production without PostgreSQL.

Do not point these RPC variables at public unauthenticated endpoints. Keep Fiber RPC on a private network or protected tunnel.

## Verification

```bash
npm run typecheck
npm run build
npm test
```

GitHub Actions runs these commands on Node.js 22 for pushes and pull requests to `main`. Local PostgreSQL can be started with `npm run db:up` and stopped with `npm run db:down`.

## Security and limitations

- Never give an LLM a wallet private key or owner API token.
- Agent tokens are random, shown once and stored as SHA-256 hashes. Revoke leaked credentials immediately.
- Use HTTPS in production.
- Keep Fiber RPC private; only the API server should reach it.
- The in-process rate limiter is not distributed. Put a managed edge rate limit in front of the API for production.
- Recipient labels are currently descriptive policy inputs, not cryptographic payee authentication.
- Agent spending budgets are currently global-policy constrained but not independently configured per agent.
- The payment request is durably idempotency-claimed before Fiber execution, but a process crash between claiming and submitting can leave a request requiring manual reconciliation. Never blindly retry an ambiguous payment with a new idempotency key.
- The database stores application records; it is not the source of truth for Fiber settlement. Always reconcile against Fiber payment status.
- This prototype is unaudited and is not suitable for production funds.

## Disclaimer

AgentVault is experimental, unaudited software. It is not endorsed, operated or audited by Nervos or Fiber. Use testnet funds only until the system has undergone independent security review.
