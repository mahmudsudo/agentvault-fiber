import { useRef, useState } from "react";
import { Fiber } from "@nervosnetwork/fiber-js";
import {
  FiberBrowserNode,
  PasswordCredentialProvider,
  scriptToAddress,
} from "@fiber-pay/sdk/browser";
import {
  ArrowDownToLine, ArrowUpRight, Copy, Link2, Play, RefreshCw, Wallet,
} from "lucide-react";

const ROUTER_PUBKEY = "0x02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71" as `0x${string}`;
const ROUTER_ADDRESS = "/dns4/bottle.fiber.channel/tcp/443/wss/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo";
const CKB = 100_000_000n;

type Props = { apiToken: string };

export default function BrowserFiberPanel({ apiToken }: Props) {
  const nodeRef = useRef<FiberBrowserNode | null>(null);
  const [password, setPassword] = useState("");
  const [nodeState, setNodeState] = useState("Not started");
  const [pubkey, setPubkey] = useState("");
  const [address, setAddress] = useState("");
  const [peers, setPeers] = useState(0);
  const [channels, setChannels] = useState<any[]>([]);
  const [amount, setAmount] = useState("1");
  const [description, setDescription] = useState("AgentVault payment request");
  const [invoice, setInvoice] = useState("");
  const [paymentInvoice, setPaymentInvoice] = useState("");
  const [recipient, setRecipient] = useState("demo-agent");
  const [paymentResult, setPaymentResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const readyChannel = channels.some((channel) =>
    String(channel.state?.state_name ?? channel.state ?? "").toLowerCase().replaceAll("_", "") === "channelready"
  );

  async function refreshNode() {
    const node = nodeRef.current;
    if (!node) return;
    const [peerResult, channelResult] = await Promise.all([node.listPeers(), node.listChannels({})]);
    setPeers(peerResult.peers.length);
    setChannels(channelResult.channels);
    setNodeState("Running · Testnet");
  }

  async function startNode() {
    if (!window.crossOriginIsolated) {
      setNotice("Browser isolation is unavailable. Reload the deployed site over HTTPS; it must send COOP and COEP headers.");
      return;
    }
    if (password.length < 12) {
      setNotice("Use a password of at least 12 characters to derive and recover this browser identity.");
      return;
    }
    setBusy(true); setNotice("");
    try {
      const credential = new PasswordCredentialProvider("agentvault-browser-testnet-v1");
      const node = new FiberBrowserNode({
        network: "testnet",
        credential,
        wasmFactory: () => new Fiber(),
        nodeConfig: {
          ckbRpcUrl: "https://testnet.ckbapp.dev/",
          databasePrefix: "agentvault-browser-testnet-v1",
          logLevel: "info",
        },
      });
      node.on("stateChange", (state) => setNodeState(state));
      const info = await node.start({ password });
      setPassword("");
      nodeRef.current = node;
      setPubkey(info.pubkey);
      setAddress(scriptToAddress(info.default_funding_lock_script, "testnet"));
      setNodeState("Running · Testnet");
      await refreshNode();
      setNotice("Browser Fiber node started. Its identity is derived from your password and stored locally by the browser credential provider.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not start the browser Fiber node.");
    } finally { setBusy(false); }
  }

  async function connectRouter() {
    const node = nodeRef.current;
    if (!node) return;
    setBusy(true); setNotice("");
    try {
      await node.connectPeer({ address: ROUTER_ADDRESS, pubkey: ROUTER_PUBKEY });
      await refreshNode();
      setNotice("Connected to the public Fiber Testnet router. A peer connection alone does not mean a payment channel is ready.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not connect to the public router.");
    } finally { setBusy(false); }
  }

  async function openChannel() {
    const node = nodeRef.current;
    if (!node) return;
    setBusy(true); setNotice("");
    try {
      const funding = ("0x" + (499n * CKB).toString(16)) as `0x${string}`;
      const opened = await node.openChannel({ pubkey: ROUTER_PUBKEY, funding_amount: funding, public: true });
      setNotice("Channel opening submitted. Wait for on-chain confirmation and CHANNEL_READY; refresh status to check progress. Channel ID: " + opened.temporary_channel_id);
      await refreshNode();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not open the channel. Check your Testnet CKB balance and peer connection.");
    } finally { setBusy(false); }
  }

  async function createBrowserInvoice() {
    const node = nodeRef.current;
    if (!node) return;
    setBusy(true); setNotice("");
    try {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(value * Number(CKB))) {
        throw new Error("Enter a positive CKB amount with up to eight decimal places.");
      }
      const preimage = ("0x" + Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")) as `0x${string}`;
      const result = await node.newInvoice({
        amount: ("0x" + BigInt(Math.round(value * Number(CKB))).toString(16)) as `0x${string}`,
        currency: "Fibt",
        payment_preimage: preimage,
        description: description.slice(0, 120),
        expiry: "0xe10",
        allow_trampoline_routing: true,
      });
      setInvoice(result.invoice_address);
      setNotice("Invoice created by this browser Fiber identity. Share it with a payer running a separate Fiber identity.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invoice creation failed.");
    } finally { setBusy(false); }
  }

  async function payBrowserInvoice() {
    const node = nodeRef.current;
    if (!node || !apiToken.trim()) {
      setNotice("Start the browser node and enter the AgentVault owner API token first.");
      return;
    }
    setBusy(true); setNotice(""); setPaymentResult("");
    let idempotencyKey = "";
    try {
      const parsed = await node.parseInvoice({ invoice: paymentInvoice.trim() });
      const parsedAmount = parsed.invoice.amount;
      if (!parsedAmount || parsed.invoice.currency !== "Fibt") {
        throw new Error("Only fixed-amount CKB Testnet Fibt invoices are supported.");
      }
      const amountShannons = BigInt(parsedAmount).toString();
      idempotencyKey = "browser:" + crypto.randomUUID();
      const authorization = await fetch("/api/browser/authorize", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + apiToken.trim() },
        body: JSON.stringify({ invoice: paymentInvoice.trim(), amountShannons, recipient, idempotencyKey }),
      });
      const permit = await authorization.json();
      if (!authorization.ok) throw new Error(permit.error ?? "AgentVault policy rejected this payment.");
      if (permit.status !== "BrowserAuthorized") throw new Error("AgentVault did not authorize browser execution.");

      const submitted = await node.sendPayment({ invoice: paymentInvoice.trim() });
      let current = submitted;
      const deadline = Date.now() + 120_000;
      while ((current.status === "Created" || current.status === "Inflight") && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 2_000));
        current = await node.getPayment({ payment_hash: submitted.payment_hash });
      }
      setPaymentResult(current.payment_hash);
      await fetch("/api/browser/complete", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + apiToken.trim() },
        body: JSON.stringify({
          idempotencyKey,
          paymentHash: current.payment_hash,
          status: current.status,
          fee: current.fee ?? "0x0",
        }),
      });
      setNotice(current.status === "Success"
        ? "Browser Fiber node reports Success. Check the receiver's invoice status independently before claiming verified receipt."
        : current.status === "Failed"
          ? "Fiber reports Failed: " + (current.failed_error ?? "payment failed")
          : "Payment remains pending. Do not resubmit until you check its existing payment hash.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Browser payment failed.");
    } finally { setBusy(false); }
  }

  async function checkInvoiceReceipt() {
    const node = nodeRef.current;
    if (!node || !invoice) return;
    try {
      const parsed = await node.parseInvoice({ invoice });
      const receipt = await node.getInvoice({ payment_hash: parsed.invoice.data.payment_hash });
      setNotice("Receiver-side invoice status: " + receipt.status + ". Only Paid confirms receipt.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not read invoice status on this receiver node.");
    }
  }

  return (
    <section className="panel browser-fiber-panel">
      <div className="panelhead">
        <div><div className="eyebrow">BROWSER-NATIVE FIBER · TESTNET</div><h2>Connect a browser Fiber node</h2></div>
        <span className="livepill"><i className={nodeRef.current ? "live" : "offline"} />{nodeState}</span>
      </div>
      <p className="mutedtext">Runs Fiber WASM in this browser. No local Fiber server or public RPC endpoint is required. Your browser stores the node identity locally.</p>
      {!nodeRef.current && <>
        <label>Wallet recovery password (12+ characters)</label>
        <input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Choose a strong password and keep it safe" />
        <button className="primary full" disabled={busy || !password} onClick={() => void startNode()}><Play size={15} />{busy ? "Starting Fiber WASM…" : "Start browser node"}</button>
      </>}
      {nodeRef.current && <>
        <div className="browser-node-meta">
          <div><small>FIBER PUBLIC KEY</small><code>{pubkey}</code></div>
          <div><small>TESTNET FUNDING ADDRESS</small><code>{address}</code></div>
          <div><small>CONNECTED PEERS / CHANNELS</small><b>{peers} peers · {channels.length} channels · {readyChannel ? "CHANNEL_READY" : "No ready channel"}</b></div>
        </div>
        <div className="hero-actions">
          <button className="secondary" disabled={busy} onClick={() => void connectRouter()}><Link2 size={15} />Connect public router</button>
          <button className="secondary" disabled={busy} onClick={() => void refreshNode()}><RefreshCw size={15} />Refresh node</button>
        </div>
        <p className="mutedtext">To open a new channel, fund the address above with at least 499 CKB plus the on-chain fee. Existing channels in the separate fiber.world lab are not shared with this website's browser identity.</p>
        <button className="secondary full" disabled={busy || !peers || readyChannel} onClick={() => void openChannel()}><Wallet size={15} />Open 499 CKB Testnet channel</button>
        <div className="content">
          <div>
            <div className="eyebrow">RECEIVE</div><h3>Create invoice</h3>
            <label>Amount (CKB)</label><input value={amount} onChange={(event) => setAmount(event.target.value)} />
            <label>Description</label><input value={description} onChange={(event) => setDescription(event.target.value)} />
            <button className="secondary full" disabled={busy} onClick={() => void createBrowserInvoice()}><ArrowDownToLine size={15} />Create invoice</button>
            {invoice && <div className="invoice"><small>FIBER INVOICE · SHARE WITH A DIFFERENT NODE</small><code>{invoice}</code><button className="secondary" onClick={() => void navigator.clipboard.writeText(invoice)}><Copy size={14} />Copy invoice</button><button className="secondary" onClick={() => void checkInvoiceReceipt()}>Check receiver receipt</button></div>}
          </div>
          <div>
            <div className="eyebrow">SEND · POLICY-GATED</div><h3>Pay invoice</h3>
            <label>Recipient label</label><input value={recipient} onChange={(event) => setRecipient(event.target.value)} />
            <label>Invoice from another Fiber identity</label><textarea rows={3} value={paymentInvoice} onChange={(event) => setPaymentInvoice(event.target.value)} placeholder="Paste fibt1… invoice" />
            <button className="primary full" disabled={busy || !apiToken.trim() || !paymentInvoice.trim() || !readyChannel} onClick={() => void payBrowserInvoice()}><ArrowUpRight size={15} />{busy ? "Processing…" : "Check policy and pay"}</button>
            <small className="mutedtext">The API authorizes the amount parsed by this browser. The browser then submits the payment; the API cannot independently verify a browser-held node's settlement.</small>
            {paymentResult && <code>Payment hash: {paymentResult}</code>}
          </div>
        </div>
      </>}
      {notice && <div className="notice" role="status">{notice}</div>}
      <small className="mutedtext">Security: never clear this site's data or forget your recovery password. The password-derived identity and channel state are browser-specific. This is experimental Testnet software.</small>
    </section>
  );
}
