# AgentVault

**The financial control plane for autonomous AI agents.**

**Hosted demo:** https://agentvault-qgdz.onrender.com/  
**Repository:** https://github.com/mahmudsudo/agentvault-fiber

The hosted API health check has been confirmed successful. The dashboard includes an experimental browser-native Fiber Testnet panel alongside the original private-RPC integration. The browser path has not yet been validated end-to-end through AgentVault; treat it as experimental.

AgentVault gives software agents narrowly scoped credentials to request Fiber payments. A deterministic policy engine applies spending limits, daily budgets and approval thresholds before the payer node is asked to route a payment. Humans retain control over exceptional payments.

> Experimental hackathon software. Not audited custody infrastructure. Use testnet funds only.

## Product status

### Implemented in this repository

- React dashboard served by the Express API.
- Separate Fiber receiver and payer RPC clients for the native-node execution path.
- Experimental browser Fiber WASM panel for starting a browser-owned Testnet node, creating invoices and requesting policy authorization before paying.
- Fiber payment-status polling and receiver-side invoice receipt lookup after payer success.
- PostgreSQL-backed policy, agent credentials, ledger, idempotency claims and approval records in production.
- Independent, revocable agent API credentials. Only SHA-256 hashes of credentials are stored.
- Deterministic global spending policy: pause, per-payment cap, daily budget, recipient-label restriction and human-approval threshold.
- Operator approval queue for payments at or above the approval threshold. No Fiber send is issued before approval.
- Owner-only policy, agent and approval administration.
- Bearer authentication, CORS origin allowlist, bounded JSON request size and basic per-process rate limiting.
- Payment status is counted as spend only when Fiber reports `Success`.

### Not yet proven / not included

- A project owner completed a Testnet keysend in the standalone Fiber Browser Node Lab. That transaction was not initiated by AgentVault and did not verify an invoice receiver. No completed two-node invoice payment through AgentVault is currently evidenced. The browser WASM path is newly integrated and still requires a full test.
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

See [BROWSER_FIBER_SETUP.md](./BROWSER_FIBER_SETUP.md) for browser WASM setup, recovery, funding, and policy-gated payment details. See [FIBER_NODE_SETUP.md](./FIBER_NODE_SETUP.md) for the original native-node/private-RPC setup.

## Browser-native Fiber demo (no local Fiber server)

The dashboard's **Connect a browser Fiber node** panel starts Fiber WASM inside the current browser profile. It uses the community `@fiber-pay/sdk/browser` wrapper with the `@nervosnetwork/fiber-js` WASM runtime, a password-derived identity, IndexedDB node storage, and a public Testnet WSS peer. This path is experimental and not yet validated end-to-end through AgentVault. The page must be served with COOP/COEP headers so `SharedArrayBuffer` is available.

1. Open the hosted AgentVault dashboard over HTTPS.
2. Enter a strong recovery password (12+ characters) and start the browser node. Reuse the same password on the same browser profile to recover the same identity.
3. Fund the displayed Testnet address. This is a new identity on the AgentVault origin; it does not share the key or channel from `fiber.world`.
4. Connect to the public Testnet router and open a channel. Wait for `CHANNEL_READY`.
5. Use a second browser profile with a separate password/identity to create an invoice, then pay it from the first profile (or vice versa).
6. The payer browser parses the invoice, requests AgentVault policy authorization, and only then calls Fiber `sendPayment`. The server records the result reported by the browser. This browser-side payment flow is not yet independently verified by the backend and must not be presented as completed settlement without receiver-side confirmation.

**Trust boundary:** the browser holds the Fiber identity and executes the payment. The backend does not possess that key and cannot independently query the browser node. The current browser completion endpoint records a browser-reported status; it is not cryptographic proof of settlement. Verify the receiver's invoice is `Paid` before claiming end-to-end receipt. Browser payments at or above the configured human-approval threshold are currently rejected rather than silently bypassing approval. This browser path is an experimental user-operated execution flow, not a custody guarantee or a cryptographically enforced spending limit.

## Two-node Fiber demo (native RPC)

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

## Deployment on Render

The root `render.yaml` is a Blueprint for a single Node web service and a managed PostgreSQL database. It uses Render's Free plans so you can test the deployment without selecting paid compute.

1. Open [Render Blueprints](https://dashboard.render.com/blueprints) and choose **New Blueprint Instance**.
2. Connect GitHub if prompted, then select `mahmudsudo/agentvault-fiber` and the `main` branch.
3. Render detects the root `render.yaml`. Review the resources: one Free web service and one Free PostgreSQL database.
4. Apply the Blueprint and wait for the first deploy to finish.
5. Open the new web service. Check **Events** and **Logs**. The deploy is ready when the health check at `/api/health` returns HTTP 200.
6. Open the service URL shown by Render. The dashboard should load. Paste the generated `API_ACCESS_TOKEN` into the owner-token field in the dashboard when prompted. To retrieve it, open the service's **Environment** page, reveal `API_ACCESS_TOKEN`, and copy it. Never publish this token or commit it to GitHub.

**Fiber nodes are deliberately not required for the first web deployment.** The dashboard/API can be deployed and inspected while the Fiber status is offline. When you have two Fiber nodes reachable securely from the API service, add `FIBER_RECEIVER_RPC_URL` and `FIBER_PAYER_RPC_URL` in Render's Environment page, then redeploy. Do not use `localhost` for a node running on your own computer: inside Render, localhost refers to the Render service container. Do not expose unauthenticated Fiber RPC ports to the public internet.

The app permits same-origin requests automatically. If you intentionally host a separate frontend on another domain, set `CORS_ORIGIN` to its exact HTTPS origin (comma-separated for multiple origins).

**Free-tier limitations:** Render Free web services spin down after 15 minutes without traffic and may take about a minute to wake. Free PostgreSQL is limited to 1 GB and expires 30 days after creation; upgrade or export the database before expiry if you need to keep its data. These settings are for a hackathon demo, not production. See [Render's free-instance limits](https://render.com/docs/free).

## Verification

```bash
npm run typecheck
npm run build
npm test
```

GitHub Actions runs these commands on Node.js 22 for pushes and pull requests to `main`. Check the latest run before submission; the most recent verified status is not yet green. Local PostgreSQL can be started with `npm run db:up` and stopped with `npm run db:down`.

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
