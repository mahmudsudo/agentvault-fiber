# AgentVault — Fiber Network Product Hackathon Submission

> Submission-ready draft, with a few owner-only fields still marked for completion. Do not claim customer interviews, production usage or successful Fiber settlement until those have actually happened.

## Project summary

**AgentVault is a financial control plane for autonomous AI agents.**

AI agents increasingly call paid APIs, purchase data, commission work and use other digital services. Giving each agent a full wallet key creates an unacceptable blast radius: a prompt injection, compromised tool or runaway loop can spend beyond the owner's intent.

AgentVault gives each agent a revocable credential and a bounded payment interface. Before the payer Fiber node sends a payment, AgentVault checks deterministic spending rules: vault pause state, per-payment ceiling, daily budget and an operator approval threshold. Payments over the threshold wait for a human decision. The receiver creates a Fiber invoice, the payer node routes it, and the app records the result after Fiber status verification.

**Tagline:** Give your AI agents the power to transact, not the power to drain your wallet.

## Problem and target audience

### Primary users

1. **AI agent developers and agent-platform teams** who need agents to buy API access, data, compute or specialist services without exposing unrestricted wallet keys.
2. **Businesses operating autonomous agents** that need a clear spending ceiling, audit trail, credential revocation and human approval for exceptional payments.
3. **Paid tool and API providers** who want to accept fast, low-friction machine-to-machine payments.

### Problem hypothesis

Agents can autonomously decide when to call tools, but their payment authority should not be delegated to the same model making the task decisions. Developers need a separate deterministic boundary between an agent's request and actual settlement.

**Validation status:** this remains a problem hypothesis. No customer interviews, paid pilots, or willingness-to-pay evidence are recorded in this repository yet. Before submission, add any real conversations you have completed; do not invent interview counts or quotes. If no interviews can be completed before the deadline, disclose that clearly and frame the first 5–10 developer pilot as the validation plan.

## Why Fiber

Fiber is the payment rail, not a decorative integration. AgentVault uses two Fiber identities:

- The **receiver node** creates an amount-specific invoice and checks the receiver-side invoice receipt.
- The **payer node** parses the invoice, submits the payment and polls Fiber's payment status.

For the native-node path, the two nodes need peer connectivity and a ready channel with sufficient directional liquidity. An experimental browser Fiber WASM path has also been added, but has not yet been proven end-to-end through AgentVault. AgentVault never describes an API request or invoice as a completed payment: only Fiber's terminal `Success` result is treated as payer-confirmed settlement. The receiver invoice status is also checked in the live smoke test.

Fiber is useful here because it is designed for fast, low-cost off-chain payments over CKB payment channels. It can support frequent small payments between agents and paid services without requiring every interaction to be a separate on-chain transaction.

## Product and current implementation

- Browser dashboard for vault policy, Fiber node status, invoices, payments, agents and approvals.
- Separate receiver and payer RPC clients.
- Official `@ckb-ccc/fiber` SDK for invoice parsing, invoice creation, payment submission, status polling and receiver invoice lookup.
- PostgreSQL storage for global policy, agent credential hashes, approvals, payment requests, idempotency claims and activity ledger.
- Revocable agent credentials; plaintext credential shown only once.
- Owner-only policy administration, credential provisioning and approval decisions.
- Per-payment ceiling, daily spend budget, pause control and approval threshold.
- Production startup fails closed if PostgreSQL is not configured.
- Script to connect two Fiber nodes, open/accept a channel and wait for `ChannelReady`.
- End-to-end smoke test that creates an invoice, pays it through the other node and checks the receiver invoice receipt.

### What is working versus what still needs proof

**Implemented in code:** API integration, policy evaluation, PostgreSQL schema and storage layer, credential authentication, approval workflow, dashboard flows and two-node channel/payment scripts. An experimental browser-native Fiber WASM panel is present; its live invoice/payment flow still needs validation.

**Live status at submission preparation:** the hosted API health endpoint has been confirmed successful by the project owner. The project owner separately completed a Testnet keysend in Fiber's Browser Node Lab; that was not an AgentVault-initiated payment and did not include receiver-invoice verification. A real two-node invoice payment through AgentVault is **not yet evidenced**. The latest browser-WASM code has not yet passed CI. Before describing the payment flow as demonstrated, record a funded two-node channel, payer status `Success`, and receiver invoice status `Paid`. The dashboard now rejects identical payer/receiver node identities and displays receiver receipt verification separately.

**Known limitations:** recipient labels are caller-provided and are not yet cryptographically bound to the Fiber invoice payee. Agent-specific budgets are not yet independently configurable; the global policy applies to all agents. The app is unaudited and is not custody software.

## Market research and product-market fit plan

### Initial customer discovery

Interview at least:
- 5 developers building autonomous agents that call paid APIs or tools;
- 3 providers of paid APIs, data or compute;
- 2 teams deploying agents in business workflows.

Ask:
1. Which services does your agent need to pay for today?
2. How are those purchases authorized and capped?
3. What happens if the agent loops, is compromised or receives malicious instructions?
4. Would per-agent budgets and a human approval queue solve a current problem?
5. Would you test Fiber-based machine payments? What network, asset and integration constraints block adoption?
6. What would you pay for: usage-based fee, monthly platform fee or enterprise controls?

Record real quotes only with permission. Do not invent interview results.

### Alternatives and differentiation

Current alternatives include manually funded wallets, general-purpose wallet APIs, prepaid API credits, payment processors and custom spending middleware. AgentVault's proposed differentiation is the combination of agent-scoped credentials, deterministic policy and Fiber-native machine payments. This needs validation against the specific workflows of interviewed teams.

### Early product-market fit signals

- Developers connect a real agent and complete repeat payments.
- A service provider accepts invoices from an agent payer.
- Users configure limits and approval thresholds rather than leaving defaults.
- Users return to the dashboard to review payments and revoke credentials.
- At least one pilot user agrees to continue testing after the hackathon.

## Business model

Potential models to validate:
- **Developer tier:** free sandbox/testnet, limited number of agents and monthly payment volume.
- **Team tier:** monthly subscription for more agents, policy controls, audit exports and approval workflows.
- **Business tier:** negotiated platform fee, dedicated deployment, access controls and integrations.

Do not add a percentage surcharge to Fiber payments until routing fees, operational costs, compliance obligations and user willingness to pay have been tested.

## Go-to-market

1. Launch an open developer demo and integration guide for agent frameworks.
2. Publish short examples: “agent buys API credits”, “agent pays for a data job”, and “agent requests approval when budget is exceeded”.
3. Recruit 5–10 agent developers for a testnet pilot.
4. Partner with paid API and data providers that want machine-to-machine customers.
5. Publish reusable SDK examples and an auditable payment event format.
6. Convert successful pilots into a hosted team plan only after security and operational reviews.

## Technical breakdown

- **Frontend:** React + Vite dashboard.
- **API:** Node.js + Express + TypeScript.
- **Payment rail:** official `@ckb-ccc/fiber` JavaScript SDK for native RPC mode; experimental browser mode uses the community `@fiber-pay/sdk` wrapper with the Fiber WASM runtime.
- **Persistence:** PostgreSQL.
- **Authorization:** owner bearer secret and separately hashed/revocable agent tokens.
- **Policy:** deterministic TypeScript checks; no LLM can modify policy.
- **Payment flow:** invoice parse → amount/currency check → policy evaluation → optional human approval → Fiber send → status polling → receiver invoice receipt check.
- **Deployment:** Render web service plus Render PostgreSQL; Fiber nodes run separately with persistent storage and private RPC reachability.

Fiber node RPC must not be exposed to the browser or public internet. Node operators must fund channels and manage liquidity.

## Demo video plan

A 3–4 minute recording should show:
1. The two Fiber node identities and their connected, ready channels.
2. AgentVault dashboard connected to receiver and payer.
3. Owner creates a scoped agent credential.
4. Receiver creates an invoice.
5. Agent submits the invoice and a small payment completes.
6. Show payer status `Success` and receiver invoice status `Paid`.
7. Submit a payment above the approval threshold; show it queued and not sent.
8. Approve it as owner and show the Fiber payment complete.
9. Pause the vault and show a new payment is blocked.
10. Explain what is implemented and identify the remaining limitations.

Record a real session. Do not replace Fiber activity with mocked success states or edit a pending payment to look settled.

## Team

- Team name: [ENTER THE REGISTERED CKBOOST TEAM NAME]
- Members: [ENTER THE EXACT CKBOOST MEMBER NAMES AND ROLES]
- Project repository: https://github.com/mahmudsudo/agentvault-fiber
- Hosted product: https://agentvault-qgdz.onrender.com/
- API health: https://agentvault-qgdz.onrender.com/api/health (owner-confirmed successful)
- Demo video: **RECORD AND ADD PUBLIC/UNLISTED URL BEFORE SUBMITTING**
- Team name and member names: **ADD THE EXACT TEAM/MEMBER DETAILS USED IN CKBOOST**
- Customer discovery: **ADD ONLY REAL INTERVIEWS/VALIDATION; CURRENTLY NOT RECORDED**

## Roadmap

1. Complete a reproducible two-node testnet payment and publish the recording.
2. Add per-agent spend ceilings and verified payee identity binding.
3. Add recovery/reconciliation for interrupted payment requests.
4. Add webhook notifications and accounting exports.
5. Add independent security review, operational monitoring and a controlled pilot.
6. Validate customer willingness to pay before selecting subscription and usage pricing.

## Risk and disclaimer

AgentVault is experimental software and has not been independently audited. It is not operated, endorsed or audited by Nervos or Fiber. The application database enforces product-level policy; it does not provide smart-contract custody or replace Fiber's protocol security. Use testnet funds only.
