import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { createInvoice, getPaymentStatus, inspectInvoice, nodeStatus, payInvoice } from "./fiber.js";
import { evaluatePayment, type Policy } from "./policy.js";

const app = express();
const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by AgentVault CORS policy"));
  },
}));
app.use(express.json({ limit: "32kb" }));

const policy: Policy = {
  perPaymentLimit: 100_000_000,
  dailyLimit: 500_000_000,
  allowedRecipients: [],
  paused: false,
};

type LedgerRow = {
  id: string;
  kind: string;
  amount?: string;
  status: string;
  reference?: string;
  createdAt: string;
};
const ledger: LedgerRow[] = [];
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const inFlightKeys = new Set<string>();

function requireApiToken(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.API_ACCESS_TOKEN;
  if (!expected || expected.length < 24) {
    return res.status(503).json({ error: "API_ACCESS_TOKEN must be configured (at least 24 characters) before mutations are enabled" });
  }
  const authorization = req.header("authorization") ?? ""; const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return res.status(401).json({ error: "A valid Bearer token is required" });
  }
  return next();
}

function mutationRateLimit(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (current.count >= 30) {
    return res.status(429).json({ error: "Too many mutation requests. Try again in one minute." });
  }
  current.count += 1;
  return next();
}

const authorizeMutation = [mutationRateLimit, requireApiToken];

function getSpentToday() {
  const today = new Date().toISOString().slice(0, 10);
  return ledger.reduce((total, row) => {
    if (row.kind !== "payment" || row.status !== "success" || !row.amount) return total;
    if (!row.createdAt.startsWith(today)) return total;
    return total + Number(row.amount);
  }, 0);
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "agentvault-api" }));

app.get("/api/fiber/status", async (_req, res) => {
  try {
    res.json(await nodeStatus());
  } catch {
    res.status(503).json({ connected: false, error: "Fiber node unavailable or not configured" });
  }
});

app.get("/api/dashboard", (_req, res) => {
  res.json({
    policy,
    spentToday: getSpentToday(),
    ledger: ledger.slice(-20).reverse(),
    mutationsConfigured: Boolean(process.env.API_ACCESS_TOKEN && process.env.API_ACCESS_TOKEN.length >= 24),
  });
});

app.post("/api/vault/pause", ...authorizeMutation, (req, res) => {
  const body = z.object({ paused: z.boolean() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "paused must be a boolean" });
  policy.paused = body.data.paused;
  res.json({ paused: policy.paused });
});

app.post("/api/invoices", ...authorizeMutation, async (req, res) => {
  const body = z.object({
    amountShannons: z.string().regex(/^[0-9]+$/).max(30),
    description: z.string().trim().min(1).max(120),
  }).safeParse(req.body);
  if (!body.success || BigInt(body.success ? body.data.amountShannons : "0") <= 0n) {
    return res.status(400).json({ error: "Provide a positive integer amount in shannons and a short description" });
  }
  try {
    const result = await createInvoice(body.data.amountShannons, body.data.description);
    ledger.push({
      id: randomUUID(),
      kind: "invoice",
      amount: body.data.amountShannons,
      status: "created",
      reference: result.invoiceAddress,
      createdAt: new Date().toISOString(),
    });
    return res.json({
      invoiceAddress: result.invoiceAddress,
      paymentHash: result.invoice.data.paymentHash,
    });
  } catch {
    return res.status(502).json({ error: "Fiber invoice creation failed. Check node connectivity and invoice settings." });
  }
});

app.post("/api/payments", ...authorizeMutation, async (req, res) => {
  const body = z.object({
    invoice: z.string().trim().min(10).max(10_000),
    amount: z.number().int().positive().safe(),
    recipient: z.string().trim().min(1).max(128),
    idempotencyKey: z.string().min(8).max(100),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid payment request" });

  if (ledger.some((row) => row.id === body.data.idempotencyKey) || inFlightKeys.has(body.data.idempotencyKey)) {
    return res.status(409).json({ error: "This idempotency key has already been used" });
  }

  inFlightKeys.add(body.data.idempotencyKey);
  try {
    const invoice = await inspectInvoice(body.data.invoice);
    if (invoice.currency !== "Fibt") {
      return res.status(400).json({ error: "Only Fiber CKB invoices (Fibt) are supported" });
    }
    if (BigInt(invoice.amountShannons) !== BigInt(body.data.amount)) {
      return res.status(400).json({ error: "Entered amount does not match the amount encoded in the Fiber invoice" });
    }

    const spentToday = getSpentToday();
    const decision = evaluatePayment(policy, body.data.amount, body.data.recipient, spentToday);
    if (!decision.allowed) return res.status(403).json({ error: decision.reason });

    const row: LedgerRow = {
      id: body.data.idempotencyKey,
      kind: "payment",
      amount: String(body.data.amount),
      status: "pending",
      reference: invoice.amountShannons,
      createdAt: new Date().toISOString(),
    };
    ledger.push(row);

    const result = await payInvoice(body.data.invoice);
    row.status = result.status.toLowerCase();
    row.reference = result.paymentHash;
    if (result.status === "Success") {
      return res.json({ ...result, policy: decision });
    }
    if (result.status === "Created" || result.status === "Inflight") {
      return res.status(202).json({ ...result, message: "Payment is still routing. Refresh status before treating it as complete." });
    }
    return res.status(502).json({ ...result, error: result.failedError ?? "Fiber payment failed" });
  } catch {
    return res.status(502).json({ error: "Fiber could not verify or complete this payment. Check the node, channel liquidity and invoice." });
  } finally {
    inFlightKeys.delete(body.data.idempotencyKey);
  }
});


app.get("/api/payments/:paymentHash", requireApiToken, async (req, res) => {
  try {
    const result = await getPaymentStatus(req.params.paymentHash);
    const row = ledger.find((entry) => entry.reference === result.paymentHash);
    if (row) row.status = result.status.toLowerCase();
    res.json(result);
  } catch {
    res.status(502).json({ error: "Could not retrieve payment status from Fiber" });
  }
});

app.use(express.static(resolve(process.cwd(), "dist"), { index: false }));
app.get("/{*splat}", (_req, res) => {
  res.sendFile(resolve(process.cwd(), "dist", "index.html"));
});

app.listen(Number(process.env.PORT ?? 8787), "0.0.0.0", () => {
  console.log("AgentVault API listening");
  if (!process.env.API_ACCESS_TOKEN || process.env.API_ACCESS_TOKEN.length < 24) {
    console.warn("Mutating API routes are disabled until API_ACCESS_TOKEN is configured (minimum 24 characters).");
  }
});
