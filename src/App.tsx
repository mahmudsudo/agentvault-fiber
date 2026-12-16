import { useEffect, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowUpRight, Bot, CheckCircle2, CircleDollarSign,
  LockKeyhole, Pause, Play, Plus, Radio, Shield, ShieldAlert, Wallet,
} from "lucide-react";

type LedgerRow = {
  id: string;
  kind: string;
  amount?: string;
  status: string;
  createdAt: string;
};
type Dashboard = {
  policy: { perPaymentLimit: number; dailyLimit: number; paused: boolean };
  spentToday: number;
  ledger: LedgerRow[];
  mutationsConfigured: boolean;
};
const money = (value: number) =>
  (value / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 }) + " CKB";

export default function App() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [fiber, setFiber] = useState<any>({ connected: false });
  const [invoice, setInvoice] = useState("");
  const [amount, setAmount] = useState("100000000");
  const [description, setDescription] = useState("Agent service payment");
  const [payerInvoice, setPayerInvoice] = useState("");
  const [recipient, setRecipient] = useState("demo-agent");
  const [apiToken, setApiToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function refresh() {
    const [dashboardResponse, fiberResponse] = await Promise.all([
      fetch("/api/dashboard"),
      fetch("/api/fiber/status"),
    ]);
    if (!dashboardResponse.ok) throw new Error("Dashboard API unavailable");
    setData(await dashboardResponse.json());
    setFiber(await fiberResponse.json());
  }

  useEffect(() => {
    void refresh().catch(() => setNotice("API unavailable. Start the server and retry."));
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 8_000);
    return () => window.clearInterval(timer);
  }, []);

  function authHeaders() {
    return {
      "content-type": "application/json",
      authorization: "Bearer " + apiToken.trim(),
    };
  }

  async function create() {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ amountShannons: amount, description }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Invoice creation failed");
      setInvoice(result.invoiceAddress);
      setNotice("Invoice created by the connected Fiber node. Share it with the paying agent.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invoice creation failed");
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    setNotice("");
    try {
      const numericAmount = Number(amount);
      if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
        throw new Error("Enter the invoice amount in shannons as a positive whole number.");
      }
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          invoice: payerInvoice.trim(),
          amount: numericAmount,
          recipient,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const result = await response.json();
      if (response.status === 202) {
        let finalStatus = result.status;
        for (let attempt = 0; attempt < 30 && (finalStatus === "Created" || finalStatus === "Inflight"); attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2_000));
          const statusResponse = await fetch("/api/payments/" + encodeURIComponent(result.paymentHash), {
            headers: { authorization: "Bearer " + apiToken.trim() },
          });
          if (!statusResponse.ok) break;
          const statusResult = await statusResponse.json();
          finalStatus = statusResult.status;
          if (finalStatus === "Failed") throw new Error(statusResult.failedError ?? "Fiber payment failed");
        }
        if (finalStatus === "Success") {
          setNotice("Fiber payment confirmed: Success · " + result.paymentHash);
        } else {
          setNotice("Payment is still pending on Fiber. Check the activity feed and payment status before treating it as complete.");
        }
      } else if (!response.ok) {
        throw new Error(result.error ?? "Payment failed");
      } else {
        setNotice("Fiber payment confirmed: " + result.status + " · " + result.paymentHash);
      }
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Payment failed");
    } finally {
      setBusy(false);
    }
  }

  async function pause() {
    setBusy(true);
    try {
      const response = await fetch("/api/vault/pause", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ paused: !data?.policy.paused }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update vault state");
      await refresh();
      setNotice(result.paused ? "Vault paused. New payments are blocked." : "Vault resumed.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Vault control failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="top">
        <a className="brand"><span className="brandmark"><LockKeyhole size={19} /></span>agentvault</a>
        <div className="topright">
          <span className="network"><i className={fiber.connected ? "live" : "offline"} />{fiber.connected ? "Fiber node connected" : "Fiber node offline"}</span>
          <span className="avatar">AV</span>
        </div>
      </header>

      <section className="hero">
        <div>
          <div className="eyebrow"><span />FINANCIAL CONTROL PLANE FOR AI</div>
          <h1>Agents that can pay.<br /><em>Not overreach.</em></h1>
          <p>Give autonomous agents bounded financial authority. Every payment is checked against deterministic policy, routed through Fiber, and recorded for review.</p>
          <div className="hero-actions">
            <button className="primary" onClick={() => document.getElementById("payment")?.scrollIntoView({ behavior: "smooth" })}><Plus size={16} />Create payment</button>
            <button className="secondary" onClick={() => void refresh()}><Activity size={16} />Refresh status</button>
          </div>
        </div>
        <div className="orb"><div className="orbinner"><Shield size={52} /><span>POLICY<br />ENFORCED</span></div></div>
      </section>

      {notice && <div className="notice" role="status">{notice}</div>}

      <section className="metrics">
        <article><div className="metriclabel"><Wallet size={16} />DAILY SPEND</div><strong>{money(data?.spentToday ?? 0)}</strong><small>of {money(data?.policy.dailyLimit ?? 500_000_000)} budget</small><div className="progress"><i style={{ width: Math.min(100, ((data?.spentToday ?? 0) / (data?.policy.dailyLimit ?? 500_000_000)) * 100) + "%" }} /></div></article>
        <article><div className="metriclabel"><Bot size={16} />AGENT IDENTITIES</div><strong>01</strong><small>Demo agent workspace</small><span className="smalltag">Policy-bound</span></article>
        <article><div className="metriclabel"><Radio size={16} />FIBER NETWORK</div><strong>{fiber.connected ? "Online" : "Offline"}</strong><small>{fiber.version ? "Node " + fiber.version : fiber.error ?? "Waiting for node connection"}</small><span className="smalltag muted">{fiber.peers ?? 0} peers · {fiber.channels ?? 0} channels</span></article>
        <article><div className="metriclabel"><ShieldAlert size={16} />VAULT CONTROL</div><strong>{data?.policy.paused ? "Paused" : "Active"}</strong><small>Emergency payment control</small><button className={data?.policy.paused ? "resume" : "pause"} disabled={busy || !apiToken.trim()} onClick={() => void pause()}>{data?.policy.paused ? <Play size={13} /> : <Pause size={13} />}{data?.policy.paused ? "Resume vault" : "Pause vault"}</button></article>
      </section>

      <section className="panel credentials">
        <div className="eyebrow">OPERATOR AUTHORIZATION</div>
        <h2>API access token</h2>
        <p className="mutedtext">Enter the server-side API_ACCESS_TOKEN to enable invoice creation, payments, and pause controls. It is held only in this page's memory and is never embedded in the app bundle.</p>
        <input type="password" autoComplete="off" placeholder="Paste API_ACCESS_TOKEN" value={apiToken} onChange={(event) => setApiToken(event.target.value)} />
        {!data?.mutationsConfigured && <small className="tokenwarning">Mutations are disabled until API_ACCESS_TOKEN is configured on the server (minimum 24 characters).</small>}
      </section>

      <section className="content">
        <div className="panel" id="payment">
          <div className="panelhead"><div><div className="eyebrow">FIBER PAYMENT RAIL</div><h2>Create a real invoice</h2></div><span className="livepill"><i className={fiber.connected ? "live" : "offline"} />{fiber.connected ? "NODE READY" : "NODE REQUIRED"}</span></div>
          <p className="mutedtext">Create an invoice on your Fiber node. The receiver shares it with the paying agent.</p>
          <label>Amount (shannons)</label><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" />
          <label>Payment description</label><input value={description} onChange={(event) => setDescription(event.target.value)} />
          <button className="primary full" disabled={busy || !fiber.connected || !apiToken.trim()} onClick={() => void create()}>{busy ? "Working…" : <><Plus size={16} />Generate Fiber invoice</>}</button>
          {invoice && <div className="invoice"><small>FIBER INVOICE ADDRESS</small><code>{invoice}</code><button className="secondary" onClick={() => void navigator.clipboard.writeText(invoice)}>Copy invoice</button></div>}
        </div>

        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">AGENT CHECKOUT</div><h2>Pay a Fiber invoice</h2></div><span className="policyicon"><ArrowUpRight size={20} /></span></div>
          <p className="mutedtext">Paste an invoice from a second Fiber identity. The API parses the invoice and checks its encoded amount before policy approval and payment submission.</p>
          <label>Receiver / agent label</label><input value={recipient} onChange={(event) => setRecipient(event.target.value)} />
          <label>Invoice amount (shannons)</label><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" />
          <label>Fiber invoice</label><textarea value={payerInvoice} onChange={(event) => setPayerInvoice(event.target.value)} placeholder="Paste fibt1… invoice here" rows={3} />
          <button className="primary full" disabled={busy || !fiber.connected || !apiToken.trim() || !payerInvoice.trim()} onClick={() => void pay()}>{busy ? "Submitting…" : <><ArrowUpRight size={16} />Authorize and pay invoice</>}</button>
          <small className="mutedtext">A pending or inflight response is not a successful payment. Only Fiber status Success is counted as spend.</small>
        </div>
      </section>

      <section className="content policycontent">
        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">AUTONOMOUS SPENDING</div><h2>Vault policy</h2></div><span className="policyicon"><Shield size={20} /></span></div>
          <div className="policyrow"><span>Per-payment ceiling</span><b>{money(data?.policy.perPaymentLimit ?? 100_000_000)}</b></div>
          <div className="policyrow"><span>Daily spending budget</span><b>{money(data?.policy.dailyLimit ?? 500_000_000)}</b></div>
          <div className="policyrow"><span>Recipient allowlist</span><b>Open demo policy</b></div>
          <div className="policyrow"><span>Authorization</span><b className="green">Deterministic</b></div>
          <div className="policyfoot"><CheckCircle2 size={16} />LLMs cannot override these rules.</div>
        </div>
        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">EXECUTION MODEL</div><h2>What enforces control?</h2></div></div>
          <p className="mutedtext">The API checks pause state, amount limits, daily budget, invoice currency, and exact invoice amount before it asks the Fiber node to pay. The LLM is not the policy authority.</p>
          <p className="mutedtext">This demo uses one operator token and an in-process ledger. It is not yet a multi-tenant custody system or a durable production vault.</p>
        </div>
      </section>

      <section className="panel ledger">
        <div className="panelhead"><div><div className="eyebrow">ACTIVITY FEED</div><h2>Recent activity</h2></div><span className="mutedtext">Auto-refresh · 8 sec</span></div>
        {!data?.ledger.length ? <div className="empty"><CircleDollarSign size={30} /><b>No transactions yet</b><span>Fiber invoices and payment attempts will appear here.</span></div> : data.ledger.map((row) => (
          <div className="tx" key={row.id}>
            <span className="txicon">{row.kind === "invoice" ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</span>
            <div className="txmain"><b>{row.kind === "invoice" ? "Invoice created" : "Agent payment"}</b><small>{new Date(row.createdAt).toLocaleString()}</small></div>
            <span className="txamount">{row.amount ? money(Number(row.amount)) : "—"}</span>
            <span className={row.status === "success" || row.status === "created" ? "status good" : "status"}>{row.status}</span>
          </div>
        ))}
      </section>
      <footer><span>AGENTVAULT · BUILT ON FIBER NETWORK</span><span>Payments execute on Fiber. Policies are enforced by the AgentVault API.</span></footer>
    </main>
  );
}
