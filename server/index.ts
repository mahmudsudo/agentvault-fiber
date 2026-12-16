import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { createInvoice, getPaymentStatus, inspectInvoice, nodeStatus, payInvoice } from "./fiber.js";
import { evaluatePayment, type Policy } from "./policy.js";
import {
  addLedger, authenticateAgent, claimPayment, closeStorage, createAgent, createApproval,
  decideApproval, getApproval, getLedger, getPolicy, getSpentToday, initializeStorage,
  listAgents, listApprovals, persistent, reserveDailyBudget, revokeAgent, setApprovalStatus, setPolicy, storageHealth,
  updatePayment, updatePaymentRequest,
} from "./storage.js";

type Actor = { kind: "owner" } | { kind: "agent"; id: string; name: string };
const app = express();
// Fiber WASM requires cross-origin isolation for SharedArrayBuffer workers.
app.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  next();
});
const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:5173,http://127.0.0.1:5173")
  .split(",").map((origin) => origin.trim()).filter(Boolean);

app.use((req, res, next) => {
  const origin = req.header("Origin");
  if (!origin) return next();
  let sameOrigin = false;
  try {
    sameOrigin = new URL(origin).host === req.get("host");
  } catch {
    return res.status(403).json({ error: "Invalid request origin" });
  }
  if (sameOrigin || allowedOrigins.includes(origin)) {
    return cors({ origin: true })(req, res, next);
  }
  return res.status(403).json({ error: "Origin is not allowed by AgentVault CORS policy" });
});
app.use(express.json({ limit: "32kb" }));

function suppliedToken(req: Request) {
  const header = req.header("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}
function ownerTokenValid(token: string) {
  const expected = process.env.API_ACCESS_TOKEN ?? "";
  if (expected.length < 24 || token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
async function requireCredential(req: Request, res: Response, next: NextFunction) {
  const token = suppliedToken(req);
  if (!token) return res.status(401).json({ error: "Bearer token required" });
  if (ownerTokenValid(token)) {
    res.locals.actor = { kind: "owner" } satisfies Actor;
    return next();
  }
  try {
    const agent = await authenticateAgent(token);
    if (!agent) return res.status(401).json({ error: "Invalid or revoked agent credential" });
    res.locals.actor = { kind: "agent", id: agent.id, name: agent.name } satisfies Actor;
    return next();
  } catch {
    return res.status(503).json({ error: "Credential store unavailable" });
  }
}
function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (!ownerTokenValid(suppliedToken(req))) return res.status(403).json({ error: "Owner authorization required" });
  res.locals.actor = { kind: "owner" } satisfies Actor;
  return next();
}
function actor(res: Response): Actor {
  return res.locals.actor as Actor;
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function mutationRateLimit(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (current.count >= 30) return res.status(429).json({ error: "Too many mutation requests. Try again in one minute." });
  current.count += 1;
  return next();
}
const ownerMutation = [mutationRateLimit, requireOwner];
const credentialMutation = [mutationRateLimit, requireCredential];

async function executePayment(input: {
  invoice: string; amount: string; recipient: string; idempotencyKey: string;
  agentId: string | null; approvalId?: string;
}, res: Response) {
  const policy = await getPolicy();
  const spentToday = await getSpentToday(input.idempotencyKey);
  const decision = evaluatePayment(policy, Number(input.amount), input.recipient, spentToday);
  if (!decision.allowed) {
    await updatePaymentRequest(input.idempotencyKey, "blocked");
    if (input.approvalId) await setApprovalStatus(input.approvalId, "failed");
    return res.status(403).json({ error: decision.reason });
  }

  await addLedger({
    id: input.idempotencyKey, kind: "payment", amount: input.amount,
    status: "pending", createdAt: new Date().toISOString(), agentId: input.agentId ?? undefined,
  });
  await updatePaymentRequest(input.idempotencyKey, "pending");
  if (input.approvalId) await setApprovalStatus(input.approvalId, "executing");

  try {
    const result = await payInvoice(input.invoice);
    const status = result.status.toLowerCase();
    await updatePayment(input.idempotencyKey, status, result.paymentHash);
    await updatePaymentRequest(input.idempotencyKey, status, result.paymentHash);
    if (input.approvalId) {
      await setApprovalStatus(input.approvalId, result.status === "Success" ? "success" : result.status === "Failed" ? "failed" : "executing");
    }
    if (result.status === "Success") {
      return res.json({
        ...result,
        policy: decision,
        payerConfirmed: true,
        receiverReceipt: result.receiverReceipt ?? "not_checked",
      });
    }
    if (result.status === "Created" || result.status === "Inflight") {
      return res.status(202).json({ ...result, message: "Payment is still routing. It is not yet confirmed as complete." });
    }
    return res.status(502).json({ ...result, error: result.failedError ?? "Fiber payment failed" });
  } catch {
    await updatePayment(input.idempotencyKey, "failed");
    await updatePaymentRequest(input.idempotencyKey, "failed");
    if (input.approvalId) await setApprovalStatus(input.approvalId, "failed");
    return res.status(502).json({ error: "Fiber could not complete this payment. Check node connectivity, channel readiness and liquidity." });
  }
}

app.get("/api/health", async (_req, res) => {
  try {
    const storage = await storageHealth();
    if (!storage.ok) return res.status(503).json({ ok: false, service: "agentvault-api", storage: "unavailable" });
    return res.json({ ok: true, service: "agentvault-api", storage: storage.persistent ? "postgresql" : "local-memory" });
  } catch {
    return res.status(503).json({ ok: false, service: "agentvault-api", storage: "unavailable" });
  }
});
app.get("/api/fiber/status", async (_req, res) => {
  try { res.json(await nodeStatus()); }
  catch { res.status(503).json({ connected: false, error: "Receiver or payer Fiber node unavailable" }); }
});
app.get("/api/dashboard", async (_req, res) => {
  try {
    const [policy, spentToday, rows, agents, approvals] = await Promise.all([
      getPolicy(), getSpentToday(), getLedger(20), listAgents(), listApprovals(),
    ]);
    res.json({
      policy, spentToday,
      ledger: rows.map(({ reference: _reference, ...row }) => row),
      agentCount: agents.filter((item: any) => item.active).length,
      pendingApprovals: approvals.filter((item) => item.status === "pending").length,
      mutationsConfigured: Boolean(process.env.API_ACCESS_TOKEN && process.env.API_ACCESS_TOKEN.length >= 24),
      persistentStorage: persistent,
    });
  } catch {
    res.status(503).json({ error: "Vault storage unavailable" });
  }
});

app.get("/api/policy", requireOwner, async (_req, res) => res.json(await getPolicy()));
app.put("/api/policy", ...ownerMutation, async (req, res) => {
  const schema = z.object({
    perPaymentLimit: z.number().int().positive().safe(),
    dailyLimit: z.number().int().positive().safe(),
    approvalThreshold: z.number().int().nonnegative().safe(),
    allowedRecipients: z.array(z.string().trim().min(1).max(128)).max(100),
    paused: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid policy values" });
  if (parsed.data.perPaymentLimit > parsed.data.dailyLimit) {
    return res.status(400).json({ error: "Per-payment limit cannot exceed daily budget" });
  }
  await setPolicy(parsed.data);
  res.json(parsed.data);
});

app.get("/api/agents", requireOwner, async (_req, res) => res.json(await listAgents()));
app.post("/api/agents", ...ownerMutation, async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Agent name must be 2–80 characters" });
  const created = await createAgent(parsed.data.name);
  res.status(201).json({ ...created, warning: "Copy this credential now. It is shown only once." });
});
app.delete("/api/agents/:id", ...ownerMutation, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid agent id" });
  const revoked = await revokeAgent(id.data);
  res.status(revoked ? 200 : 404).json({ revoked });
});

app.post("/api/vault/pause", ...ownerMutation, async (req, res) => {
  const parsed = z.object({ paused: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "paused must be a boolean" });
  const policy = await getPolicy();
  policy.paused = parsed.data.paused;
  await setPolicy(policy);
  res.json({ paused: policy.paused });
});

app.post("/api/invoices", ...credentialMutation, async (req, res) => {
  const parsed = z.object({
    amountShannons: z.string().regex(/^[0-9]+$/).max(30),
    description: z.string().trim().min(1).max(120),
  }).safeParse(req.body);
  if (!parsed.success || BigInt(parsed.success ? parsed.data.amountShannons : "0") <= 0n) {
    return res.status(400).json({ error: "Provide a positive integer amount in shannons and a short description" });
  }
  try {
    const result = await createInvoice(parsed.data.amountShannons, parsed.data.description);
    await addLedger({
      id: randomUUID(), kind: "invoice", amount: parsed.data.amountShannons,
      status: "created", reference: result.invoiceAddress, createdAt: new Date().toISOString(),
      agentId: actor(res).kind === "agent" ? (actor(res) as Extract<Actor,{kind:"agent"}>).id : undefined,
    });
    res.json({ invoiceAddress: result.invoiceAddress, paymentHash: result.invoice.data.paymentHash });
  } catch {
    res.status(502).json({ error: "Fiber invoice creation failed. Verify receiver node and network settings." });
  }
});

app.post("/api/browser/authorize", ...credentialMutation, async (req, res) => {
  const parsed = z.object({
    invoice: z.string().trim().min(10).max(10_000),
    amountShannons: z.string().regex(/^[0-9]+$/).max(30),
    recipient: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().regex(/^browser:[0-9a-f-]{36}$/i),
  }).safeParse(req.body);
  if (!parsed.success || BigInt(parsed.success ? parsed.data.amountShannons : "0") <= 0n) {
    return res.status(400).json({ error: "Invalid browser payment authorization request" });
  }
  const amount = Number(parsed.data.amountShannons);
  if (!Number.isSafeInteger(amount)) return res.status(400).json({ error: "Payment amount exceeds the safe integer range" });
  try {
    const policy = await getPolicy();
    const decision = evaluatePayment(policy, amount, parsed.data.recipient, await getSpentToday());
    if (!decision.allowed) return res.status(403).json({ error: decision.reason });
    if (amount >= policy.approvalThreshold) {
      return res.status(403).json({ error: "This browser-executed payment reaches the human-approval threshold. Browser approval execution is not enabled yet; lower the payment amount or use the server-node approval flow." });
    }
    const claimed = await claimPayment(parsed.data.idempotencyKey, parsed.data.invoice, String(amount), parsed.data.recipient,
      actor(res).kind === "agent" ? (actor(res) as Extract<Actor,{kind:"agent"}>).id : null);
    if (!claimed) return res.status(409).json({ error: "This browser payment authorization key has already been used" });
    const reserved = await reserveDailyBudget(parsed.data.idempotencyKey, policy.dailyLimit);
    if (!reserved) {
      await updatePaymentRequest(parsed.data.idempotencyKey, "blocked");
      return res.status(403).json({ error: "Daily budget would be exceeded" });
    }
    await addLedger({
      id: parsed.data.idempotencyKey, kind: "payment", amount: String(amount),
      status: "pending", createdAt: new Date().toISOString(),
      agentId: actor(res).kind === "agent" ? (actor(res) as Extract<Actor,{kind:"agent"}>).id : undefined,
    });
    await updatePaymentRequest(parsed.data.idempotencyKey, "browser_authorized");
    return res.json({ status: "BrowserAuthorized", idempotencyKey: parsed.data.idempotencyKey, policy: decision });
  } catch {
    return res.status(503).json({ error: "Could not reserve browser payment against AgentVault policy" });
  }
});

app.post("/api/browser/complete", ...credentialMutation, async (req, res) => {
  const parsed = z.object({
    idempotencyKey: z.string().regex(/^browser:[0-9a-f-]{36}$/i),
    paymentHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    status: z.enum(["Success", "Failed", "Created", "Inflight"]),
    fee: z.string().max(80).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid browser payment result" });
  try {
    const normalized = parsed.data.status === "Success" ? "success" : parsed.data.status.toLowerCase();
    await updatePayment(parsed.data.idempotencyKey, normalized, parsed.data.paymentHash);
    await updatePaymentRequest(parsed.data.idempotencyKey, normalized, parsed.data.paymentHash);
    return res.json({ recorded: true, status: parsed.data.status, verification: "browser-reported" });
  } catch {
    return res.status(503).json({ error: "Could not record browser payment result" });
  }
});

app.post("/api/payments", ...credentialMutation, async (req, res) => {
  const parsed = z.object({
    invoice: z.string().trim().min(10).max(10_000),
    amount: z.number().int().positive().safe(),
    recipient: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().min(8).max(100),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid payment request" });
  const currentActor = actor(res);
  const agentId = currentActor.kind === "agent" ? currentActor.id : null;

  try {
    const invoice = await inspectInvoice(parsed.data.invoice);
    if (invoice.currency !== "Fibt") return res.status(400).json({ error: "Only CKB-denominated Fibt invoices are supported" });
    if (BigInt(invoice.amountShannons) !== BigInt(parsed.data.amount)) {
      return res.status(400).json({ error: "Entered amount does not match the amount encoded in the Fiber invoice" });
    }
    const policy = await getPolicy();
    const decision = evaluatePayment(policy, parsed.data.amount, parsed.data.recipient, await getSpentToday());
    if (!decision.allowed) return res.status(403).json({ error: decision.reason });

    const claimed = await claimPayment(parsed.data.idempotencyKey, parsed.data.invoice, String(parsed.data.amount), parsed.data.recipient, agentId);
    if (!claimed) return res.status(409).json({ error: "This idempotency key has already been used" });
    const budgetReserved = await reserveDailyBudget(parsed.data.idempotencyKey, policy.dailyLimit);
    if (!budgetReserved) {
      await updatePaymentRequest(parsed.data.idempotencyKey, "blocked");
      return res.status(403).json({ error: "Daily budget would be exceeded, including pending and approval-queued payments" });
    }

    if (parsed.data.amount >= policy.approvalThreshold && currentActor.kind === "agent") {
      const approval = await createApproval(parsed.data.idempotencyKey, parsed.data.invoice, String(parsed.data.amount), parsed.data.recipient, agentId);
      await updatePaymentRequest(parsed.data.idempotencyKey, "approval_required");
      return res.status(202).json({ status: "ApprovalRequired", approvalId: approval.id, message: "This payment requires operator approval before Fiber execution." });
    }
    if (parsed.data.amount >= policy.approvalThreshold && currentActor.kind === "owner") {
      const approval = await createApproval(parsed.data.idempotencyKey, parsed.data.invoice, String(parsed.data.amount), parsed.data.recipient, null);
      await updatePaymentRequest(parsed.data.idempotencyKey, "approval_required");
      return res.status(202).json({ status: "ApprovalRequired", approvalId: approval.id, message: "This payment is queued for explicit operator approval." });
    }
    return executePayment({
      invoice: parsed.data.invoice, amount: String(parsed.data.amount), recipient: parsed.data.recipient,
      idempotencyKey: parsed.data.idempotencyKey, agentId,
    }, res);
  } catch {
    return res.status(502).json({ error: "Fiber could not parse the invoice or vault storage is unavailable." });
  }
});

app.get("/api/approvals", requireOwner, async (_req, res) => res.json(await listApprovals()));
app.post("/api/approvals/:id/approve", ...ownerMutation, async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.id);
  if (!parsedId.success) return res.status(400).json({ error: "Invalid approval id" });
  const approval = await getApproval(parsedId.data);
  if (!approval || approval.status !== "pending") return res.status(404).json({ error: "Pending approval not found" });
  const changed = await decideApproval(approval.id, "approved");
  if (!changed) return res.status(409).json({ error: "Approval has already been decided" });
  return executePayment({
    invoice: approval.invoice, amount: approval.amount, recipient: approval.recipient,
    idempotencyKey: approval.idempotencyKey, agentId: approval.agentId, approvalId: approval.id,
  }, res);
});
app.post("/api/approvals/:id/reject", ...ownerMutation, async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.id);
  if (!parsedId.success) return res.status(400).json({ error: "Invalid approval id" });
  const approval = await getApproval(parsedId.data);
  if (!approval || approval.status !== "pending") return res.status(404).json({ error: "Pending approval not found" });
  const changed = await decideApproval(approval.id, "rejected");
  if (!changed) return res.status(409).json({ error: "Approval has already been decided" });
  await updatePaymentRequest(approval.idempotencyKey, "rejected");
  res.json({ status: "rejected" });
});

app.get("/api/payments/:paymentHash", ...credentialMutation, async (req, res) => {
  const parsedHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/).safeParse(req.params.paymentHash);
  if (!parsedHash.success) return res.status(400).json({ error: "Invalid Fiber payment hash" });
  try {
    const result = await getPaymentStatus(parsedHash.data);
    await updatePayment(result.paymentHash, result.status);
    res.json(result);
  } catch {
    res.status(502).json({ error: "Could not retrieve payment status from the payer Fiber node" });
  }
});

app.use(express.static(resolve(process.cwd(), "dist"), { index: false }));
app.get("/{*splat}", (_req, res) => res.sendFile(resolve(process.cwd(), "dist", "index.html")));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  res.status(500).json({ error: message });
});

async function main() {
  await initializeStorage();
  const server = app.listen(Number(process.env.PORT ?? 8787), "0.0.0.0", () => {
    console.log("AgentVault API listening; storage:", persistent ? "PostgreSQL" : "local memory (development only)");
    if (!process.env.API_ACCESS_TOKEN || process.env.API_ACCESS_TOKEN.length < 24) {
      console.warn("Owner mutations are disabled until API_ACCESS_TOKEN is configured (minimum 24 characters).");
    }
  });
  const shutdown = () => server.close(() => { void closeStorage().finally(() => process.exit(0)); });
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
void main().catch((error) => {
  console.error("AgentVault startup failed:", error);
  process.exit(1);
});
