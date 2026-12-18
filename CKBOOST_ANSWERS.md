# CKBoost answer sheet — AgentVault

Use this as the source for the CKBoost quests. Edit it into your own words before submitting. Do not leave the owner-only fields blank and do not invent customer research, team details or a successful payment.

## Project name

AgentVault

## One-line description

A financial control plane that lets autonomous AI agents request Fiber payments under deterministic spending limits and human approval.

## Project summary

AI agents increasingly need to pay for API access, data, compute and other digital services. Giving an agent unrestricted wallet authority creates a large blast radius if its prompt, tools or execution loop are compromised. AgentVault separates the agent's ability to request a payment from the owner's authority to approve and settle it.

Each agent receives an independent revocable API credential. Before a payment is sent, the AgentVault backend checks deterministic rules: vault pause state, per-payment ceiling, daily budget and allowed recipient labels. Payments above the configured threshold wait for an owner decision. The receiver Fiber node creates an invoice; a separate payer Fiber node parses and pays it. The application checks Fiber payment status and, when successful, verifies the receiver invoice receipt.

## Target audience

1. AI agent developers and agent-platform teams whose agents need to purchase API calls, data, compute or specialist services.
2. Businesses deploying autonomous agents that need budget ceilings, revocable credentials, activity records and human approval for exceptional spending.
3. Paid API, data and compute providers that want to accept machine-to-machine payments.

## Problem and why it matters

The agent that decides which tools to call should not also have unrestricted authority over the owner's funds. A prompt injection, compromised tool or runaway loop can create unexpected spending. AgentVault places a deterministic application policy between an agent's request and Fiber settlement.

## Why Fiber Network

Fiber is the payment rail, not a branding layer. AgentVault uses separate receiver and payer Fiber identities. The receiver creates an amount-specific invoice and checks its invoice receipt. The payer parses the invoice, submits the payment and polls its status. The nodes need peer connectivity, a ready payment channel and sufficient directional liquidity. Only Fiber's payer-side `Success` and receiver-side invoice `Paid` together are presented as verified end-to-end settlement.

## Current implementation

- Hosted React dashboard and Express API.
- PostgreSQL persistence for policy, agent credential hashes, approvals, idempotency claims, payment requests and ledger.
- Independent, revocable agent API credentials; plaintext tokens are shown once and only hashes are stored.
- Deterministic global spending policy: pause, per-payment limit, daily budget, recipient-label allowlist and human-approval threshold.
- Owner-only policy, agent and approval administration.
- Separate Fiber receiver and payer SDK clients for native-node mode; experimental browser WASM node panel and policy-authorization flow (pending live validation).
- Two-node channel setup helper and an end-to-end smoke test.
- Dashboard rejects identical receiver and payer Fiber node identities and distinguishes payer success from receiver invoice receipt verification.

## Hosted app and code

- Hosted app: https://agentvault-qgdz.onrender.com/
- API health: https://agentvault-qgdz.onrender.com/api/health
- Repository: https://github.com/mahmudsudo/agentvault-fiber
- Fiber SDK documentation: https://www.fiber.world/docs/build/sdk/js

## Market research and product-market fit

**Current evidence:** No customer interviews, paid pilots, signed provider integrations or willingness-to-pay results are recorded in this project yet. The target users and problem are hypotheses, not validated traction.

**Validation plan:** Interview 5–10 AI agent developers and paid API/data providers. Ask what their agents currently pay for, how they limit payment authority, what happens after a compromised tool or runaway loop, whether a human approval threshold would help, and what integration/network constraints they would face with Fiber. Recruit 5–10 developers for a testnet pilot and measure successful repeat payments, policy configuration, credential revocations and repeat usage. Add only real findings to the final submission.

## User acquisition and go-to-market

Start with developer-led distribution: publish an integration guide and working examples for agent frameworks, then recruit a small group of agent developers to run testnet pilots. Demonstrate practical use cases such as paying for API credits, a data job or a compute task. Partner with paid API and data providers that want machine-to-machine customers. Use pilot feedback to decide whether to offer a hosted team tier or self-hosted deployment. Do not claim partnerships or users until confirmed.

## Business model hypothesis

- Developer sandbox: free testnet usage and a limited number of agent credentials.
- Team plan: subscription for multiple agents, policy controls, approval workflows and audit exports.
- Business plan: dedicated deployment, integrations and operational support.

Pricing and any transaction fee require customer validation, cost modelling and legal/compliance review.

## Technical breakdown

- Frontend: React + Vite.
- API: Node.js + Express + TypeScript.
- Fiber integration: official `@ckb-ccc/fiber` JavaScript SDK.
- Database: PostgreSQL.
- Authorization: owner bearer secret plus separately hashed/revocable agent credentials.
- Policy: deterministic TypeScript checks; no LLM can override policy.
- Payment flow: invoice parse and amount/currency verification → idempotency claim and budget reservation → policy evaluation → optional human approval → payer Fiber send → payer status polling → receiver invoice receipt verification.
- Deployment: Render web service and PostgreSQL. Fiber nodes run separately and their RPC endpoints must remain private.

## What is proven and what is not

The hosted API health endpoint has been confirmed successful by the project owner. The project owner separately completed a Testnet keysend in the standalone Fiber Browser Node Lab. That payment was not executed by AgentVault and did not verify a receiver invoice. The experimental AgentVault browser-WASM integration has not yet passed CI or an end-to-end invoice test.

**Not yet proven:** this repository does not yet contain evidence of a completed two-node invoice payment executed through AgentVault. A real payment demo requires two distinct funded testnet nodes, a peer connection, a channel in `ChannelReady`, sufficient liquidity, payer status `Success` and receiver invoice status `Paid`. The dashboard can be hosted without Fiber nodes, but a dashboard-only demo is not a completed Fiber payment demo.

## Roadmap

1. Complete and record reproducible two-node Fiber testnet payments.
2. Add independently configurable per-agent spend ceilings and verified payee identity binding.
3. Add robust reconciliation for interrupted or ambiguous payment requests.
4. Add webhooks, notifications and accounting exports.
5. Complete independent security review and operational hardening before any production-funds use.
6. Validate repeat usage and willingness to pay through developer pilots.

## Team and demo fields — complete before submission

- Team name: **[ENTER REGISTERED CKBOOST TEAM NAME]**
- Team member(s), role(s): **[ENTER REAL MEMBER NAMES AND ROLES]**
- Demo video (public or unlisted): **[PASTE RECORDED VIDEO URL]**
- Real customer discovery findings: **[ADD ONLY IF ACTUALLY COMPLETED; OTHERWISE SAY NOT YET VALIDATED]**
- Fiber payment evidence: **[ADD PAYER PAYMENT HASH + SUCCESS AND RECEIVER INVOICE PAID ONLY AFTER A REAL PASS]**

## Security and disclaimer

AgentVault is experimental, unaudited software. It is not endorsed, operated or audited by Nervos or Fiber. It is not a smart-contract vault and does not custody owner wallet private keys. Recipient labels are caller-supplied and are not cryptographic payee identity. Agent budgets currently inherit the global policy. Use testnet funds only.
