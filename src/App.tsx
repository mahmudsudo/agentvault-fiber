import { useEffect, useState } from "react";
import BrowserFiberPanel from "./components/BrowserFiberPanel";
import {
  Activity, ArrowDownLeft, ArrowUpRight, Bot, CheckCircle2, CircleDollarSign,
  LockKeyhole, Pause, Play, Plus, Radio, Shield, ShieldAlert, Wallet, UserPlus,
  KeyRound, Check, X, RefreshCw,
} from "lucide-react";

type LedgerRow = { id: string; kind: string; amount?: string; status: string; createdAt: string; agentId?: string };
type Agent = { id: string; name: string; active: boolean };
type Approval = { id: string; amount: string; recipient: string; status: string; createdAt: string; agentId: string | null };
type Policy = { perPaymentLimit: number; dailyLimit: number; approvalThreshold: number; paused: boolean; allowedRecipients: string[] };
type Dashboard = {
  policy: Policy; spentToday: number; ledger: LedgerRow[]; agentCount: number;
  pendingApprovals: number; mutationsConfigured: boolean; persistentStorage: boolean;
};
const money = (value: number) => (value / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 }) + " CKB";

export default function App() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [fiber, setFiber] = useState<any>({ connected: false });
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [invoice, setInvoice] = useState("");
  const [amount, setAmount] = useState("100000000");
  const [description, setDescription] = useState("Agent service payment");
  const [payerInvoice, setPayerInvoice] = useState("");
  const [recipient, setRecipient] = useState("demo-agent");
  const [apiToken, setApiToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [newAgentName, setNewAgentName] = useState("Research agent");
  const [issuedAgentToken, setIssuedAgentToken] = useState("");
  const [perPaymentLimit, setPerPaymentLimit] = useState("100000000");
  const [dailyLimit, setDailyLimit] = useState("500000000");
  const [approvalThreshold, setApprovalThreshold] = useState("50000000");
  const [allowedRecipients, setAllowedRecipients] = useState("");
  const [policyDirty, setPolicyDirty] = useState(false);

  async function refresh() {
    const [dashboardResponse, fiberResponse] = await Promise.all([fetch("/api/dashboard"), fetch("/api/fiber/status")]);
    if (!dashboardResponse.ok) throw new Error("Dashboard API unavailable");
    const dashboard: Dashboard = await dashboardResponse.json();
    setData(dashboard);
    setFiber(await fiberResponse.json());
    setPerPaymentLimit(String(dashboard.policy.perPaymentLimit));
    setDailyLimit(String(dashboard.policy.dailyLimit));
    setApprovalThreshold(String(dashboard.policy.approvalThreshold));
    setAllowedRecipients(dashboard.policy.allowedRecipients.join("\n"));
    if (apiToken.trim()) {
      const headers = { authorization: "Bearer " + apiToken.trim() };
      const [approvalResponse, agentResponse] = await Promise.all([
        fetch("/api/approvals", { headers }), fetch("/api/agents", { headers }),
      ]);
      if (approvalResponse.ok) setApprovals(await approvalResponse.json());
      if (agentResponse.ok) setAgents(await agentResponse.json());
    }
  }

  useEffect(() => {
    void refresh().catch(() => setNotice("API unavailable. Start the server and retry."));
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 8_000);
    return () => window.clearInterval(timer);
  }, [apiToken]);

  function authHeaders() {
    return { "content-type": "application/json", authorization: "Bearer " + apiToken.trim() };
  }

  async function create() {
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/invoices", { method: "POST", headers: authHeaders(), body: JSON.stringify({ amountShannons: amount, description }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Invoice creation failed");
      setInvoice(result.invoiceAddress);
      setNotice("Invoice created on the receiver Fiber node. Share it with the paying agent.");
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Invoice creation failed"); }
    finally { setBusy(false); }
  }

  async function pay() {
    setBusy(true); setNotice("");
    try {
      const numericAmount = Number(amount);
      if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0) throw new Error("Enter a positive whole-number amount in shannons.");
      const response = await fetch("/api/payments", {
        method: "POST", headers: authHeaders(),
        body: JSON.stringify({ invoice: payerInvoice.trim(), amount: numericAmount, recipient, idempotencyKey: crypto.randomUUID() }),
      });
      const result = await response.json();
      if (response.status === 202 && result.status === "ApprovalRequired") {
        setNotice("Payment queued for human approval. Fiber has not been asked to send it yet.");
        await refresh(); return;
      }
      if (response.status === 202) {
        let finalStatus = result.status;
        let receiverReceipt = result.receiverReceipt;
        for (let attempt = 0; attempt < 30 && (finalStatus === "Created" || finalStatus === "Inflight"); attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2_000));
          const statusResponse = await fetch("/api/payments/" + encodeURIComponent(result.paymentHash), { headers: { authorization: "Bearer " + apiToken.trim() } });
          if (!statusResponse.ok) break;
          const statusResult = await statusResponse.json();
          finalStatus = statusResult.status;
          receiverReceipt = statusResult.receiverReceipt ?? receiverReceipt;
          if (finalStatus === "Failed") throw new Error(statusResult.failedError ?? "Fiber payment failed");
        }
        setNotice(finalStatus === "Success"
          ? String(receiverReceipt).toLowerCase() === "paid"
            ? "Fiber settlement verified: payer Success + receiver invoice Paid · " + result.paymentHash
            : "Payer reports Success, but receiver receipt is " + String(receiverReceipt ?? "not checked") + ". Verify the receiver before claiming end-to-end settlement."
          : "Payment remains pending on Fiber. Do not treat it as paid yet.");
      } else if (!response.ok) throw new Error(result.error ?? "Payment failed");
      else if (result.status === "Success" && String(result.receiverReceipt).toLowerCase() === "paid") {
        setNotice("Fiber settlement verified: payer Success + receiver invoice Paid · " + result.paymentHash);
      } else {
        setNotice("Payer reports " + result.status + ", but receiver receipt is " + String(result.receiverReceipt ?? "not checked") + ". Verify before claiming end-to-end settlement.");
      }
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Payment failed"); }
    finally { setBusy(false); }
  }

  async function pause() {
    setBusy(true);
    try {
      const response = await fetch("/api/vault/pause", { method: "POST", headers: authHeaders(), body: JSON.stringify({ paused: !data?.policy.paused }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update vault state");
      await refresh(); setNotice(result.paused ? "Vault paused. New payments are blocked." : "Vault resumed.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Vault control failed"); }
    finally { setBusy(false); }
  }

  async function createAgent() {
    setBusy(true); setNotice(""); setIssuedAgentToken("");
    try {
      const response = await fetch("/api/agents", { method: "POST", headers: authHeaders(), body: JSON.stringify({ name: newAgentName }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create agent");
      setIssuedAgentToken(result.token);
      setNotice("Agent credential created. Copy it now; it will not be shown again.");
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Agent creation failed"); }
    finally { setBusy(false); }
  }

  async function revokeAgent(id: string) {
    const response = await fetch("/api/agents/" + id, { method: "DELETE", headers: authHeaders() });
    const result = await response.json();
    if (!response.ok) { setNotice(result.error ?? "Could not revoke agent"); return; }
    setNotice("Agent credential revoked."); await refresh();
  }

  async function decideApproval(id: string, decision: "approve" | "reject") {
    setBusy(true);
    try {
      const response = await fetch("/api/approvals/" + id + "/" + decision, { method: "POST", headers: authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Approval action failed");
      setNotice(decision === "approve" ? "Approval accepted. Fiber payment execution has started; check its status." : "Payment request rejected. No Fiber payment was sent.");
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Approval action failed"); }
    finally { setBusy(false); }
  }

  async function savePolicy() {
    setBusy(true);
    try {
      const response = await fetch("/api/policy", {
        method: "PUT", headers: authHeaders(),
        body: JSON.stringify({
          perPaymentLimit: Number(perPaymentLimit), dailyLimit: Number(dailyLimit),
          approvalThreshold: Number(approvalThreshold),
          allowedRecipients: allowedRecipients.split("\n").map((item) => item.trim()).filter(Boolean),
          paused: data?.policy.paused ?? false,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Policy update failed");
      setPolicyDirty(false); await refresh(); setNotice("Spending policy saved to the vault database.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Policy update failed"); }
    finally { setBusy(false); }
  }

  return (
    <main className="shell">
      <header className="top">
        <a className="brand"><span className="brandmark"><LockKeyhole size={19} /></span>agentvault</a>
        <div className="topright">
          <span className="network"><i className={fiber.connected ? "live" : "offline"} />{fiber.connected ? "Fiber nodes connected" : "Fiber nodes offline"}</span>
          <span className="avatar">AV</span>
        </div>
      </header>

      <section className="hero">
        <div>
          <div className="eyebrow"><span />FINANCIAL CONTROL PLANE FOR AI</div>
          <h1>Agents that can pay.<br /><em>Not overreach.</em></h1>
          <p>Give autonomous agents bounded financial authority. Every request is checked against deterministic policy, exceptional payments wait for human approval, and settlement runs over Fiber.</p>
          <div className="hero-actions">
            <button className="primary" onClick={() => document.getElementById("payment")?.scrollIntoView({ behavior: "smooth" })}><Plus size={16} />Create payment</button>
            <button className="secondary" onClick={() => void refresh()}><RefreshCw size={16} />Refresh status</button>
          </div>
        </div>
        <div className="orb"><div className="orbinner"><Shield size={52} /><span>POLICY<br />ENFORCED</span></div></div>
      </section>

      {notice && <div className="notice" role="status">{notice}</div>}

      <section className="metrics">
        <article><div className="metriclabel"><Wallet size={16} />DAILY COMMITTED</div><strong>{money(data?.spentToday ?? 0)}</strong><small>of {money(data?.policy.dailyLimit ?? 500_000_000)} budget</small><div className="progress"><i style={{ width: Math.min(100, ((data?.spentToday ?? 0) / (data?.policy.dailyLimit ?? 500_000_000)) * 100) + "%" }} /></div></article>
        <article><div className="metriclabel"><Bot size={16} />ACTIVE AGENTS</div><strong>{String(data?.agentCount ?? 0).padStart(2,"0")}</strong><small>Revocable agent identities</small><span className="smalltag">Scoped credentials</span></article>
        <article><div className="metriclabel"><Radio size={16} />FIBER NETWORK</div><strong>{fiber.connected ? "Online" : "Offline"}</strong><small>{fiber.version ? "Node " + fiber.version : fiber.error ?? "Waiting for both nodes"}</small><span className="smalltag muted">{fiber.peers ?? 0} peers · {fiber.channels ?? 0} channels</span></article>
        <article><div className="metriclabel"><ShieldAlert size={16} />VAULT CONTROL</div><strong>{data?.policy.paused ? "Paused" : "Active"}</strong><small>{data?.pendingApprovals ?? 0} approvals waiting</small><button className={data?.policy.paused ? "resume" : "pause"} disabled={busy || !apiToken.trim()} onClick={() => void pause()}>{data?.policy.paused ? <Play size={13} /> : <Pause size={13} />}{data?.policy.paused ? "Resume vault" : "Pause vault"}</button></article>
      </section>

      <section className="panel credentials">
        <div className="eyebrow">OPERATOR AUTHORIZATION</div>
        <h2>Owner API token</h2>
        <p className="mutedtext">Enter the server-side API_ACCESS_TOKEN. It stays in this page's memory and is never embedded in the frontend build.</p>
        <input type="password" autoComplete="off" placeholder="Paste owner API token" value={apiToken} onChange={(event) => setApiToken(event.target.value)} />
        <div className="storage-state"><span className={data?.persistentStorage ? "live" : "offline"} />{data?.persistentStorage ? "PostgreSQL persistence active" : "Local development memory mode"}</div>
        {!data?.mutationsConfigured && <small className="tokenwarning">Mutations are disabled until API_ACCESS_TOKEN is configured on the server.</small>}
      </section>

      <BrowserFiberPanel apiToken={apiToken} />

      <section className="content">
        <div className="panel" id="payment">
          <div className="panelhead"><div><div className="eyebrow">FIBER RECEIVER NODE</div><h2>Create a real invoice</h2></div><span className="livepill"><i className={fiber.connected ? "live" : "offline"} />{fiber.connected ? "CONNECTED" : "NODE REQUIRED"}</span></div>
          <p className="mutedtext">The receiver node creates the invoice. Share it with an agent that has a separate payer node and channel liquidity.</p>
          <label>Amount (shannons)</label><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" />
          <label>Payment description</label><input value={description} onChange={(event) => setDescription(event.target.value)} />
          <button className="primary full" disabled={busy || !fiber.connected || !apiToken.trim()} onClick={() => void create()}>{busy ? "Working…" : <><Plus size={16} />Generate Fiber invoice</>}</button>
          {invoice && <div className="invoice"><small>FIBER INVOICE ADDRESS</small><code>{invoice}</code><button className="secondary" onClick={() => void navigator.clipboard.writeText(invoice)}>Copy invoice</button></div>}
        </div>
        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">AGENT CHECKOUT</div><h2>Pay a Fiber invoice</h2></div><span className="policyicon"><ArrowUpRight size={20} /></span></div>
          <p className="mutedtext">Paste an invoice from a second Fiber identity. The server parses its encoded amount before applying policy and routing payment.</p>
          <label>Recipient label (not verified payee identity)</label><input value={recipient} onChange={(event) => setRecipient(event.target.value)} />
          <label>Invoice amount (shannons)</label><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric" />
          <label>Fiber invoice</label><textarea value={payerInvoice} onChange={(event) => setPayerInvoice(event.target.value)} placeholder="Paste fibt1… invoice here" rows={3} />
          <button className="primary full" disabled={busy || !fiber.connected || !apiToken.trim() || !payerInvoice.trim()} onClick={() => void pay()}>{busy ? "Submitting…" : <><ArrowUpRight size={16} />Authorize and pay invoice</>}</button>
          <small className="mutedtext">Above the approval threshold, the request waits for an operator. Only Fiber Success counts as paid.</small>
        </div>
      </section>

      <section className="content policycontent">
        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">AUTONOMOUS SPENDING</div><h2>Deterministic vault policy</h2></div><span className="policyicon"><Shield size={20} /></span></div>
          <label>Per-payment ceiling (shannons)</label><input value={perPaymentLimit} onChange={(event) => { setPolicyDirty(true); setPerPaymentLimit(event.target.value); }} inputMode="numeric" />
          <label>Daily budget (shannons)</label><input value={dailyLimit} onChange={(event) => { setPolicyDirty(true); setDailyLimit(event.target.value); }} inputMode="numeric" />
          <label>Human approval threshold (shannons)</label><input value={approvalThreshold} onChange={(event) => { setPolicyDirty(true); setApprovalThreshold(event.target.value); }} inputMode="numeric" />
          <label>Allowed recipient labels (one per line; blank means unrestricted)</label><textarea rows={3} value={allowedRecipients} onChange={(event) => { setPolicyDirty(true); setAllowedRecipients(event.target.value); }} />
          <button className="secondary full" disabled={busy || !apiToken.trim()} onClick={() => void savePolicy()}>Save policy</button>
          <div className="policyfoot"><CheckCircle2 size={16} />LLMs cannot override these rules.</div>
        </div>
        <div className="panel">
          <div className="panelhead"><div><div className="eyebrow">AGENT IDENTITIES</div><h2>Provision credentials</h2></div><span className="policyicon"><UserPlus size={20} /></span></div>
          <p className="mutedtext">Each agent receives an independent revocable API key. Store the key in your agent's secret manager, not its prompt or source code.</p>
          <label>Agent name</label><input value={newAgentName} onChange={(event) => setNewAgentName(event.target.value)} />
          <button className="primary full" disabled={busy || !apiToken.trim()} onClick={() => void createAgent()}><KeyRound size={15} />Create agent credential</button>
          {issuedAgentToken && <div className="invoice"><small>NEW AGENT TOKEN · SHOWN ONCE</small><code>{issuedAgentToken}</code><button className="secondary" onClick={() => void navigator.clipboard.writeText(issuedAgentToken)}>Copy credential</button></div>}
          <div className="agentlist">{agents.map((item) => <div className="agentrow" key={item.id}><span><Bot size={15} />{item.name}</span><b>{item.active ? "ACTIVE" : "REVOKED"}</b>{item.active && <button className="textbutton" onClick={() => void revokeAgent(item.id)}>Revoke</button>}</div>)}</div>
        </div>
      </section>

      <section className="panel ledger">
        <div className="panelhead"><div><div className="eyebrow">HUMAN-IN-THE-LOOP CONTROL</div><h2>Payment approvals</h2></div><span className="mutedtext">{approvals.filter((item) => item.status === "pending").length} pending</span></div>
        {!apiToken.trim() ? <div className="empty">Enter the owner token to review approvals.</div> :
          !approvals.filter((item) => item.status === "pending").length ? <div className="empty"><CheckCircle2 size={26} /><b>No pending approvals</b><span>Higher-risk agent payments will appear here.</span></div> :
          approvals.filter((item) => item.status === "pending").map((item) => <div className="approvalrow" key={item.id}>
            <div><b>{item.recipient}</b><small>{money(Number(item.amount))} · {new Date(item.createdAt).toLocaleString()}</small></div>
            <button className="resume" disabled={busy} onClick={() => void decideApproval(item.id,"approve")}><Check size={14} />Approve</button>
            <button className="pause" disabled={busy} onClick={() => void decideApproval(item.id,"reject")}><X size={14} />Reject</button>
          </div>)}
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
      <footer><span>AGENTVAULT · BUILT ON FIBER NETWORK</span><span>Application-layer policy. Fiber handles off-chain payment routing.</span></footer>
    </main>
  );
}
