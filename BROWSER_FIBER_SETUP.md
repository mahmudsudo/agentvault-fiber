# Browser Fiber integration

AgentVault can run a Fiber node inside the user's browser. It does not require a local native Fiber daemon or a publicly exposed Fiber RPC endpoint.

## Runtime and hosting requirements

- Fiber WASM runs in the browser using `@nervosnetwork/fiber-js` through `@fiber-pay/sdk/browser`.
- The app must be served over HTTPS and set:
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Embedder-Policy: require-corp`
- These headers enable `crossOriginIsolated` and `SharedArrayBuffer`, which Fiber WASM workers require.
- The browser connects outbound to a public Fiber Testnet WSS peer. AgentVault's API does not proxy the Fiber peer protocol.

## Identity and recovery

The browser panel uses `PasswordCredentialProvider` with the fixed application identifier `agentvault-browser-testnet-v1`. A password-derived Fiber and CKB keypair is used by the WASM node. The provider stores a salt in IndexedDB; the password is required to derive the same keys again.

- Use a unique, strong password of at least 12 characters.
- Store it in a password manager. AgentVault cannot recover it.
- Do not clear this site's storage or browser profile while the identity has active channels.
- Different browser profiles and different origins have separate identities and IndexedDB databases.
- The identity and channel from `https://www.fiber.world/labs/browser-node` are not accessible to AgentVault because browser origin storage is isolated. Starting the node on AgentVault creates a separate identity that must be funded separately.
- The current prototype uses the WASM node's own CKB key for channel funding. It does not import a wallet key or provide a hardware-wallet signing flow.

## Testnet peer and channel

The browser panel connects to the public Testnet Bottle router using its WSS multiaddress and Fiber public key. The current public peer accepts channels from 499 CKB; keep extra CKB for the on-chain funding transaction fee. Peer requirements can change, so check the Fiber Network Resources page before funding.

1. Start the browser node.
2. Copy the Testnet funding address displayed in AgentVault.
3. Fund it with sufficient Testnet CKB.
4. Connect to the public router.
5. Open a 499 CKB channel and wait for `CHANNEL_READY`.
6. Use a second browser profile and separate password to create the receiving invoice. Share the invoice with the payer profile.

## Policy and trust boundary

For invoice payments, the payer browser parses the invoice locally and submits the amount, invoice, recipient label, and unique idempotency key to `POST /api/browser/authorize`. The API applies the configured pause, per-payment ceiling, daily budget, and recipient-label policy before returning `BrowserAuthorized`. Only then does the browser call Fiber `sendPayment`.

After the browser polls Fiber's payer status, it reports the payment hash and status to `POST /api/browser/complete`.

Important limitations:

- The backend does not hold the browser node's private key and cannot independently parse the invoice or query its local Fiber state.
- The amount used for the server-side policy decision is supplied by the browser after local invoice parsing. A modified client can lie about this amount.
- The completion endpoint records a browser-reported status; it is not an independently verified Fiber receipt.
- A payer's `Success` is not enough to claim receiver-side settlement. The receiving browser must query its own invoice and report `Paid`.
- Browser payments at or above the human-approval threshold are rejected by this path until a browser-aware approval executor is implemented.
- The user can always bypass application policy by using their browser node directly. AgentVault does not cryptographically constrain the user's own Fiber identity.
- This flow is experimental Testnet software. Do not use it for real funds.

For stronger settlement verification, use the native-node mode documented in `FIBER_NODE_SETUP.md`, where the backend can independently query both payer and receiver RPC endpoints.
