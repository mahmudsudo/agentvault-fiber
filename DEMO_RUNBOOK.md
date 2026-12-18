# AgentVault demo recording checklist and narration

Target length: 3–4 minutes. Record the real hosted app and the actual two-node Fiber testnet environment. Keep the terminal or node output visible when proving settlement.

## Before recording

- [ ] Both Fiber nodes are on the same testnet.
- [ ] Both nodes are peer-connected.
- [ ] The channel is `ChannelReady` on both sides.
- [ ] Receiver and payer RPC endpoints are private and reachable from the AgentVault API.
- [ ] Render PostgreSQL is connected and the dashboard reports persistent storage.
- [ ] Owner API token is configured.
- [ ] AgentVault API and dashboard are deployed.
- [ ] Test invoice amount is below the approval threshold for the first payment.
- [ ] A second payment amount is above the threshold for the approval demonstration.
- [ ] Testnet funds are available for fees and channel liquidity.
- [ ] No private keys, preimages, API secrets or RPC credentials appear in the recording.

## Narration and screen sequence

### 0:00–0:25 — Problem

“Autonomous agents can choose and call tools, but they should not have unrestricted access to the owner's wallet. AgentVault separates an agent's ability to request a payment from the authority to approve and settle it.”

### 0:25–0:55 — Architecture

“AgentVault gives each agent a revocable API credential. The backend applies deterministic policy. Fiber is the actual payment rail: one node creates the invoice and a separate node pays it. PostgreSQL stores the policy, approvals and activity.”

Show receiver and payer node status and ready channel.

### 0:55–1:35 — Create and pay

Create a small invoice on the receiver side. Copy it into the payer flow. Submit payment. Show the payment status reaching `Success`. Show the receiver-side invoice status reaching `Paid`.

Do not call it successful before both checks have been shown.

### 1:35–2:15 — Agent identity and policy

Create a new agent credential. Explain that the plaintext key is shown once and only its hash is stored. Show the spending ceiling, daily budget and approval threshold.

### 2:15–2:55 — Human approval

Submit an invoice above the approval threshold. Show the pending approval. Explain that AgentVault has not sent the Fiber payment yet. Approve it as the owner and show the resulting Fiber payment status.

### 2:55–3:20 — Emergency pause

Pause the vault and attempt a new payment. Show that policy blocks it before the payer node is asked to send.

### 3:20–3:45 — Honest limitations and close

“AgentVault is a hackathon prototype. It is not audited custody software. Payee identity binding and independent per-agent budgets remain on the roadmap. The demonstrated transfers use Fiber testnet channels and real Fiber invoice/payment status.”

## Evidence to keep

- A short screen recording of both nodes and the app.
- Payer payment hash and final `Success` status.
- Receiver invoice payment status.
- Git commit used for the recording.
- Redacted environment/config summary (never include secrets).
- Notes about any failures or manual setup steps.


## Alternative browser-WASM recording (only after you validate it)

The AgentVault browser panel is experimental. Do not record it as a successful AgentVault payment unless you have completed the full flow on the deployed AgentVault origin.

1. Open the deployed app in a modern browser and confirm `window.crossOriginIsolated` is true in DevTools.
2. Start a browser Fiber node with a strong recovery password. Keep the password private; do not show it on screen.
3. Fund the AgentVault-origin Testnet address and connect to the public Testnet router.
4. Open a channel and wait until the channel list explicitly reports `CHANNEL_READY`.
5. In a second browser profile, start a separate identity, fund it, connect and create a fixed-amount invoice.
6. Paste the receiver invoice into the payer profile. Enter the owner API token privately and submit a small payment below the approval threshold.
7. Show payer status `Success`, then switch to the receiver profile and show invoice status `Paid`.
8. Explain that the backend records browser-reported status and cannot independently query the browser-held node. This is a demo trust limitation, not a cryptographic policy guarantee.

If the browser flow is not fully tested, record the native two-node flow instead. A keysend made separately in Fiber's Browser Node Lab is not an AgentVault payment and must be labeled as a separate Fiber test.
