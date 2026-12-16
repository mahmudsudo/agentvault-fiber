import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Policy } from "./policy.js";

export type LedgerRow = {
  id: string;
  kind: "invoice" | "payment";
  amount?: string;
  status: string;
  reference?: string;
  createdAt: string;
  agentId?: string;
};
export type AgentRecord = { id: string; name: string; tokenHash: string; active: boolean };
export type ApprovalRecord = {
  id: string; idempotencyKey: string; invoice: string; amount: string;
  recipient: string; agentId: string | null; status: string; createdAt: string;
};

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
  : null;

const fallback = {
  policy: {
    perPaymentLimit: 100_000_000,
    dailyLimit: 500_000_000,
    approvalThreshold: 50_000_000,
    allowedRecipients: [] as string[],
    paused: false,
  } as Policy & { approvalThreshold: number },
  ledger: [] as LedgerRow[],
  agents: new Map<string, AgentRecord>(),
  approvals: new Map<string, ApprovalRecord>(),
  idempotency: new Set<string>(),
  paymentRequests: new Map<string, { status: string; paymentHash?: string; amount?: string; createdAt: string }>(),
};

export const persistent = Boolean(pool);

export async function initializeStorage() {
  if (!pool) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL is required in production; refusing to start with volatile vault state");
    }
    return;
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS vault_policy (
      id integer PRIMARY KEY CHECK (id = 1),
      policy jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS agents (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      token_hash text NOT NULL UNIQUE,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id text PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('invoice','payment')),
      amount numeric(30,0),
      status text NOT NULL,
      reference text,
      agent_id uuid REFERENCES agents(id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS ledger_created_kind_status_idx ON ledger(created_at, kind, status);
    CREATE TABLE IF NOT EXISTS payment_requests (
      idempotency_key text PRIMARY KEY,
      invoice text NOT NULL,
      amount numeric(30,0) NOT NULL,
      recipient text NOT NULL,
      agent_id uuid REFERENCES agents(id),
      status text NOT NULL,
      payment_hash text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS approvals (
      id uuid PRIMARY KEY,
      idempotency_key text NOT NULL UNIQUE REFERENCES payment_requests(idempotency_key),
      invoice text NOT NULL,
      amount numeric(30,0) NOT NULL,
      recipient text NOT NULL,
      agent_id uuid REFERENCES agents(id),
      status text NOT NULL CHECK (status IN ('pending','approved','rejected','executing','success','failed')),
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz
    );
  `);
  await pool.query(
    "INSERT INTO vault_policy(id,policy) VALUES(1,$1::jsonb) ON CONFLICT(id) DO NOTHING",
    [JSON.stringify(fallback.policy)],
  );
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function authenticateAgent(token: string): Promise<AgentRecord | null> {
  if (!pool) {
    const hash = hashToken(token);
    return [...fallback.agents.values()].find((agent) => agent.tokenHash === hash && agent.active) ?? null;
  }
  const result = await pool.query(
    "SELECT id,name,token_hash AS \"tokenHash\",active FROM agents WHERE token_hash=$1 AND active=true",
    [hashToken(token)],
  );
  return result.rows[0] ?? null;
}

export async function createAgent(name: string) {
  const id = randomUUID();
  const token = "av_agent_" + randomBytes(32).toString("hex");
  const agent = { id, name, tokenHash: hashToken(token), active: true };
  if (pool) {
    await pool.query("INSERT INTO agents(id,name,token_hash) VALUES($1,$2,$3)", [id,name,agent.tokenHash]);
  } else fallback.agents.set(id, agent);
  return { id, name, token };
}

export async function listAgents() {
  if (!pool) return [...fallback.agents.values()].map(({tokenHash: _hash,...agent}) => agent);
  const result = await pool.query("SELECT id,name,active,created_at AS \"createdAt\" FROM agents ORDER BY created_at DESC");
  return result.rows;
}

export async function revokeAgent(id: string) {
  if (pool) {
    const result = await pool.query("UPDATE agents SET active=false WHERE id=$1 RETURNING id", [id]);
    return result.rowCount === 1;
  }
  const agent = fallback.agents.get(id);
  if (!agent) return false;
  agent.active = false;
  return true;
}

export async function getPolicy(): Promise<Policy & { approvalThreshold: number }> {
  if (!pool) return structuredClone(fallback.policy);
  const result = await pool.query("SELECT policy FROM vault_policy WHERE id=1");
  return { ...fallback.policy, ...(result.rows[0]?.policy ?? {}) };
}

export async function setPolicy(policy: Policy & { approvalThreshold: number }) {
  if (pool) {
    await pool.query(
      "INSERT INTO vault_policy(id,policy) VALUES(1,$1::jsonb) ON CONFLICT(id) DO UPDATE SET policy=EXCLUDED.policy,updated_at=now()",
      [JSON.stringify(policy)],
    );
  } else fallback.policy = structuredClone(policy);
}

export async function addLedger(row: LedgerRow) {
  if (pool) {
    await pool.query(
      "INSERT INTO ledger(id,kind,amount,status,reference,agent_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [row.id,row.kind,row.amount ?? null,row.status,row.reference ?? null,row.agentId ?? null,row.createdAt],
    );
  } else fallback.ledger.push(row);
}

export async function updatePayment(identifier: string, status: string, paymentHash?: string) {
  if (pool) {
    await pool.query(
      "UPDATE ledger SET status=$2,reference=COALESCE($3,reference) WHERE id=$1 OR reference=$1",
      [identifier,status.toLowerCase(),paymentHash ?? null],
    );
    await pool.query(
      "UPDATE payment_requests SET status=$2,payment_hash=COALESCE($3,payment_hash) WHERE idempotency_key=$1 OR payment_hash=$1",
      [identifier,status.toLowerCase(),paymentHash ?? null],
    );
    await pool.query(
      "UPDATE approvals SET status=CASE WHEN $2='success' THEN 'success' WHEN $2='failed' THEN 'failed' ELSE 'executing' END WHERE idempotency_key=$1 OR idempotency_key IN (SELECT idempotency_key FROM payment_requests WHERE payment_hash=$1)",
      [identifier,status.toLowerCase()],
    );
  } else {
    for (const row of fallback.ledger) {
      if (row.id === identifier || row.reference === identifier) {
        row.status = status.toLowerCase();
        if (paymentHash) row.reference = paymentHash;
      }
    }
    for (const [key, request] of fallback.paymentRequests) {
      if (key === identifier || request.paymentHash === identifier) {
        request.status = status.toLowerCase();
        if (paymentHash) request.paymentHash = paymentHash;
        const approval = [...fallback.approvals.values()].find((item) => item.idempotencyKey === key);
        if (approval) approval.status = status.toLowerCase() === "success" || status.toLowerCase() === "failed" ? status.toLowerCase() : "executing";
      }
    }
  }
}

export async function getLedger(limit = 30): Promise<LedgerRow[]> {
  if (!pool) return fallback.ledger.slice(-limit).reverse();
  const result = await pool.query(
    "SELECT id,kind,amount::text AS amount,status,reference,agent_id AS \"agentId\",created_at AS \"createdAt\" FROM ledger ORDER BY created_at DESC LIMIT $1",
    [limit],
  );
  return result.rows.map((row) => ({...row, createdAt: new Date(row.createdAt).toISOString()}));
}

export async function getSpentToday(excludeRequestKey?: string): Promise<number> {
  if (!pool) {
    const day = new Date().toISOString().slice(0,10);
    const ledgerTotal = fallback.ledger.reduce((total,row) =>
      row.kind === "payment" &&
      ["success","pending","created","inflight"].includes(row.status) &&
      row.createdAt.startsWith(day) &&
      row.id !== excludeRequestKey
        ? total + Number(row.amount ?? 0) : total, 0);
    const reservedTotal = [...fallback.paymentRequests.entries()].reduce((total,[key,request]) =>
      ["claimed","approval_required"].includes(request.status) && request.createdAt.startsWith(day) && key !== excludeRequestKey
        ? total + Number(request.amount ?? 0) : total, 0);
    return ledgerTotal + reservedTotal;
  }
  const result = await pool.query(
    "SELECT (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE kind='payment' AND status IN ('success','pending','created','inflight') AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND ($1::text IS NULL OR id <> $1)) + (SELECT COALESCE(SUM(amount),0) FROM payment_requests WHERE status IN ('claimed','approval_required') AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND ($1::text IS NULL OR idempotency_key <> $1)) AS total",
    [excludeRequestKey ?? null],
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function reserveDailyBudget(key: string, dailyLimit: number): Promise<boolean> {
  if (!pool) return (await getSpentToday()) <= dailyLimit;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(42001, 1)");
    const result = await client.query(
      "SELECT (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE kind='payment' AND status IN ('success','pending','created','inflight') AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + (SELECT COALESCE(SUM(amount),0) FROM payment_requests WHERE status IN ('claimed','approval_required') AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS total",
    );
    const allowed = Number(result.rows[0]?.total ?? 0) <= dailyLimit;
    if (!allowed) {
      await client.query("UPDATE payment_requests SET status='blocked' WHERE idempotency_key=$1", [key]);
    }
    await client.query("COMMIT");
    return allowed;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function claimPayment(key: string, invoice: string, amount: string, recipient: string, agentId: string | null) {
  if (!pool) {
    if (fallback.idempotency.has(key)) return false;
    fallback.idempotency.add(key);
    fallback.paymentRequests.set(key, { status: "claimed", amount, createdAt: new Date().toISOString() });
    return true;
  }
  const result = await pool.query(
    "INSERT INTO payment_requests(idempotency_key,invoice,amount,recipient,agent_id,status) VALUES($1,$2,$3,$4,$5,'claimed') ON CONFLICT(idempotency_key) DO NOTHING RETURNING idempotency_key",
    [key,invoice,amount,recipient,agentId],
  );
  return result.rowCount === 1;
}

export async function updatePaymentRequest(key: string, status: string, paymentHash?: string) {
  if (pool) await pool.query(
    "UPDATE payment_requests SET status=$2,payment_hash=COALESCE($3,payment_hash) WHERE idempotency_key=$1",
    [key,status,paymentHash ?? null],
  );
  else {
    const request = fallback.paymentRequests.get(key);
    if (request) { request.status = status; if (paymentHash) request.paymentHash = paymentHash; }
  }
}

export async function createApproval(key: string, invoice: string, amount: string, recipient: string, agentId: string | null) {
  const approval = {id:randomUUID(),idempotencyKey:key,invoice,amount,recipient,agentId,status:"pending",createdAt:new Date().toISOString()};
  if (pool) {
    await pool.query(
      "INSERT INTO approvals(id,idempotency_key,invoice,amount,recipient,agent_id,status) VALUES($1,$2,$3,$4,$5,$6,'pending')",
      [approval.id,key,invoice,amount,recipient,agentId],
    );
  } else fallback.approvals.set(approval.id,approval);
  return approval;
}

export async function getApproval(id: string): Promise<ApprovalRecord | null> {
  if (!pool) return fallback.approvals.get(id) ?? null;
  const result = await pool.query(
    "SELECT id,idempotency_key AS \"idempotencyKey\",invoice,amount::text AS amount,recipient,agent_id AS \"agentId\",status,created_at AS \"createdAt\" FROM approvals WHERE id=$1",
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listApprovals(): Promise<ApprovalRecord[]> {
  if (!pool) return [...fallback.approvals.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const result = await pool.query(
    "SELECT id,idempotency_key AS \"idempotencyKey\",invoice,amount::text AS amount,recipient,agent_id AS \"agentId\",status,created_at AS \"createdAt\" FROM approvals ORDER BY created_at DESC LIMIT 100",
  );
  return result.rows;
}

export async function decideApproval(id: string, decision: "approved" | "rejected") {
  if (!pool) {
    const item=fallback.approvals.get(id);
    if (!item || item.status!=="pending") return false;
    item.status=decision;
    return true;
  }
  const result = await pool.query(
    "UPDATE approvals SET status=$2,decided_at=now() WHERE id=$1 AND status='pending' RETURNING id",
    [id,decision],
  );
  return result.rowCount === 1;
}

export async function setApprovalStatus(id: string, status: "executing" | "success" | "failed") {
  if (!pool) { const item=fallback.approvals.get(id); if(item) item.status=status; return; }
  await pool.query("UPDATE approvals SET status=$2 WHERE id=$1", [id,status]);
}

export async function closeStorage() {
  await pool?.end();
}

export async function storageHealth() {
  if (!pool) return { ok: process.env.NODE_ENV !== "production", persistent: false };
  await pool.query("SELECT 1");
  return { ok: true, persistent: true };
}
