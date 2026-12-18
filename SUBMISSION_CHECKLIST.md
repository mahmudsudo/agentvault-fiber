# AgentVault — Final CKBoost Submission Checklist

Official campaign: https://ckboost.netlify.app/campaign/0x279c0e333974713deec12ddb210bb787ae07ae54b884cbc141d26fe9f03ca450

Official rules and deliverables: https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371

Deadline: **18 December 2026, 23:59 UTC (19 December 2026, 00:59 Africa/Lagos).** Submit through CKBoost; a GitHub README is not a substitute for the CKBoost submission.

## Already prepared

- [x] New, user-facing product concept and implementation: AgentVault.
- [x] Hosted interface: https://agentvault-qgdz.onrender.com/
- [x] Hosted API health endpoint: https://agentvault-qgdz.onrender.com/api/health (owner-confirmed successful).
- [x] Repository: https://github.com/mahmudsudo/agentvault-fiber
- [x] Render deployment guide and environment/security notes.
- [x] Technical breakdown, product summary, target audience, proposed business model, roadmap and go-to-market draft in HACKATHON_SUBMISSION.md.
- [x] Two-node Fiber setup and real-payment smoke-test instructions.
- [x] Demo recording runbook in DEMO_RUNBOOK.md.
- [x] GitHub Actions passed dependency install, TypeScript typecheck, production build and tests on commit `480fbf0b6ba6edb16fd9ecc712838c665dbbc87d`.

## Must be completed by the project owner

- [ ] Sign in to CKBoost with the account used to register for the hackathon.
- [ ] Open the campaign above and complete every required quest/subtask, including the product/problem, audience, market research, product-market fit, user acquisition and Fiber integration fields.
- [ ] Enter the exact team name and member details associated with the CKBoost registration. Do not leave team/member placeholders.
- [ ] Add any actual customer interviews, user feedback or pilot commitments. If none have been completed, state that honestly and describe the validation plan; do not fabricate quotes, counts or traction.
- [ ] Record a 3–4 minute demo video and paste its public or unlisted URL into CKBoost.
- [ ] Provide the hosted app URL and repository URL.
- [ ] Make the repository accessible to hackathon judges as required by the campaign.
- [ ] Review every answer in CKBoost for accuracy, then submit before the deadline and confirm the submission receipt/status.
- [ ] If eligible, follow the campaign's post-hackathon process to claim up to $20 in AI tooling allowance; retain the relevant receipts.

## Fiber demo evidence and remaining validation

- [x] Project owner completed a Testnet keysend in the standalone Fiber Browser Node Lab (success, zero fee). This proves that browser-node keysend worked in that lab only; it was not initiated by AgentVault and did not prove receiver invoice settlement.
- [ ] Validate the AgentVault browser-WASM integration on the hosted origin: cross-origin isolation, start node, connect peer, open/ready channel, create invoice in a second profile, authorize and pay from payer profile, and confirm receiver invoice `Paid`.

## Native two-node Fiber proof — required before claiming native end-to-end payment

The hosted dashboard is deployed, but this repository does not yet contain evidence of a completed two-node invoice payment through AgentVault. Do not call the payment flow live or successful until all checks below pass:

- [ ] Two distinct Fiber testnet nodes, with persistent data directories and separate identities.
- [ ] Both nodes peer-connected and a channel in `ChannelReady` state on both sides.
- [ ] Sufficient testnet CKB and directional channel liquidity.
- [ ] Private receiver and payer RPC endpoints reachable from the AgentVault API.
- [ ] Dashboard reports two distinct connected Fiber nodes.
- [ ] Smoke test reports payer payment `Success`.
- [ ] Receiver node reports the matching invoice `Paid`.
- [ ] Save the redacted payment hash/status evidence and record the actual run in the video.

Follow FIBER_NODE_SETUP.md for native nodes or BROWSER_FIBER_SETUP.md for the experimental browser path. The hosted Render service does not fund wallets, create peers or provision channel liquidity. Do not expose unauthenticated Fiber RPC endpoints publicly.

## Suggested video sequence

1. Introduce the agent-spending problem and AgentVault's deterministic policy boundary.
2. Show the hosted dashboard and PostgreSQL persistence indicator.
3. Show two distinct Fiber nodes and their ready channel.
4. Create a receiver invoice and pay it from the separate payer identity.
5. Show payer `Success` and receiver invoice `Paid`.
6. Provision a revocable agent credential and explain that it is shown once.
7. Demonstrate an above-threshold human approval and the emergency pause.
8. Close with the current limitations: unaudited prototype, caller-provided recipient labels, global rather than independent per-agent budgets, and no smart-contract custody.

If an AgentVault invoice payment cannot be completed before the deadline, show the standalone Browser Node Lab keysend only as separate Fiber Testnet evidence, not as an AgentVault payment. Record only what is actually working and explicitly identify the missing AgentVault settlement as incomplete. A dashboard-only recording does not satisfy the functional-demo requirement.

## Important security reminders

- Never put Render's `API_ACCESS_TOKEN`, agent credentials, private keys, preimages or Fiber RPC secrets in CKBoost, GitHub, chat or the video.
- Do not use mainnet funds for this hackathon prototype.
- Do not describe AgentVault as audited, non-custodial smart-contract vault infrastructure, or as a Fiber protocol feature. It is an application-layer policy service that calls Fiber nodes.
