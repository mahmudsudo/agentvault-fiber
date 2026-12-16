# Two-node Fiber testnet setup

AgentVault's real payment flow needs two Fiber identities. The receiver creates the invoice; the payer sends it. A single node pointed at itself is only a connectivity/UI smoke test, not proof of a two-party payment.

This guide follows the official [Fiber v0.10.1 configuration reference](https://www.fiber.world/docs/operate/config-reference) and [JavaScript SDK two-party guide](https://www.fiber.world/docs/build/sdk/js). Use the exact version family documented for this app: Fiber Node v0.10.1 and `@ckb-ccc/fiber` `0.0.0-canary-20260505020844`.

## 1. Prepare two persistent node directories

On a machine or private host with the Fiber binary and CKB testnet connectivity:

```bash
sudo mkdir -p /var/lib/fiber/receiver /var/lib/fiber/payer
sudo chown -R "$USER":"$USER" /var/lib/fiber
```

Each node must keep its own data directory and keys. Do not copy the same node data directory between identities. Back up node state and protect wallet material.

## 2. Create separate testnet configs

Use the official Minimal Testnet Config as the source of truth for the `fiber.scripts` block and bootnode addresses:
https://www.fiber.world/docs/operate/config-reference#example-minimal-testnet-config

Create two config files from that example. The relevant differences are:

**Receiver config** (RPC 8237, P2P 8238):

```yaml
fiber:
  listening_addr: "/ip4/0.0.0.0/tcp/8238"
  chain: testnet
  announce_listening_addr: true
  auto_accept_channel_ckb_funding_amount: 0
  # Copy the current testnet bootnode_addrs and scripts from the official config reference.
rpc:
  listening_addr: "127.0.0.1:8237"
ckb:
  rpc_url: "https://testnet.ckbapp.dev/"
services:
  - fiber
  - rpc
  - ckb
```

**Payer config** (RPC 8227, P2P 8228):

```yaml
fiber:
  listening_addr: "/ip4/0.0.0.0/tcp/8228"
  chain: testnet
  announce_listening_addr: true
  # Copy the current testnet bootnode_addrs and scripts from the official config reference.
rpc:
  listening_addr: "127.0.0.1:8227"
ckb:
  rpc_url: "https://testnet.ckbapp.dev/"
services:
  - fiber
  - rpc
  - ckb
```

The abbreviated configs above are not complete by themselves: Fiber testnet requires the correct `FundingLock` and `CommitmentLock` script configuration. Copy the full, current `scripts` and `bootnode_addrs` entries from the official configuration reference rather than inventing or reusing stale values.

RPC listens on loopback so it is not publicly exposed. P2P listens on the configured network interface so the two nodes can connect. If the nodes are on different hosts, use their reachable public/private P2P addresses and firewall only the required P2P ports. Do not expose the JSON-RPC ports to the public internet.

## 3. Start the nodes with distinct persistent storage

```bash
fnn --config /etc/fiber/receiver.yml --dir /var/lib/fiber/receiver
fnn --config /etc/fiber/payer.yml --dir /var/lib/fiber/payer
```

Run each command as a separate service/process. The node configuration reference explains startup flags and service dependencies. Confirm each node reports a distinct pubkey and that both use `testnet`.

Both nodes need CKB testnet funds for channel funding, reserves and transaction fees. Claim testnet CKB using the official Nervos testnet faucet linked from the Fiber hackathon materials. Do not assume the faucet or a hosted LSP automatically creates a ready channel.

## 4. Connect and open the channel

From the receiver node's logs/peer details, obtain:
- its public Fiber node pubkey;
- its reachable P2P multiaddr, including peer ID.

Set in AgentVault's `.env`:

```dotenv
FIBER_RECEIVER_RPC_URL=http://127.0.0.1:8237
FIBER_PAYER_RPC_URL=http://127.0.0.1:8227
FIBER_RECEIVER_P2P_ADDRESS=/ip4/RECEIVER_HOST/tcp/8238/p2p/RECEIVER_PEER_ID
FIBER_RECEIVER_PUBKEY=0xRECEIVER_PUBKEY
```

Choose channel funding amounts that your two testnet wallets can actually afford. The script defaults are taken from the official SDK walkthrough (500 CKB payer contribution and 100 CKB receiver contribution); override them if needed:

```dotenv
FIBER_PAYER_FUNDING_AMOUNT_HEX=0xba43b7400
FIBER_RECEIVER_FUNDING_AMOUNT_HEX=0x2540be400
```

Then run:

```bash
npm run fiber:channel
```

The script connects the payer to the receiver, opens the channel, asks the receiver to accept it and polls both nodes until each reports `ChannelReady`. It does not fund either wallet for you. The channel funding transaction must confirm on CKB before it is ready.

## 5. Run the AgentVault payment proof

Start PostgreSQL and AgentVault, then set the owner API token in your shell:

```bash
export API_ACCESS_TOKEN='the-owner-token-from-your-local-env'
npm run fiber:smoke
```

The smoke test:
1. creates an invoice through AgentVault on the receiver node;
2. submits payment through AgentVault on the payer node;
3. polls until payer status is `Success`;
4. queries the receiver node and requires invoice status `Paid`.

The default smoke amount is 1,000,000 shannons (0.01 CKB), below the default approval threshold. Change `SMOKE_PAYMENT_SHANNONS` only if the amount remains within the active policy and below the approval threshold.

A successful run prints `PASS`. Anything else is a failure to investigate; do not describe a pending payment as settled.

## Operational security

- Never expose Fiber JSON-RPC to the public internet without Fiber's supported authentication and network controls.
- Keep each node's data directory, keys and wallet material private and backed up.
- Use testnet only for the hackathon.
- A channel must be `ChannelReady` and have sufficient directional liquidity for the payment amount plus routing fees.
- Opening a channel commits CKB on-chain and may take time; this is not a free or instantaneous setup step.
- Do not commit node config files containing private keys, credentials or local secret paths.
