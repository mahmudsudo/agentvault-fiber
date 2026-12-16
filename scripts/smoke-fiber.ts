import "dotenv/config";
import { FiberSDK } from "@ckb-ccc/fiber";
import { randomUUID } from "node:crypto";

const baseUrl = (process.env.AGENTVAULT_URL ?? "http://localhost:8787").replace(/\/$/, "");
const token = process.env.API_ACCESS_TOKEN;
const amount = process.env.SMOKE_PAYMENT_SHANNONS ?? "1000000";
const receiverEndpoint = process.env.FIBER_RECEIVER_RPC_URL;
if (!token || token.length < 24 || !receiverEndpoint) {
  throw new Error("Set API_ACCESS_TOKEN and FIBER_RECEIVER_RPC_URL before running the real Fiber smoke test");
}

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(baseUrl + path, {
    ...init,
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      ...init.headers,
    },
  });
  const body = await response.json() as Record<string, any>;
  if (!response.ok && response.status !== 202) {
    throw new Error(path + " returned " + response.status + ": " + (body.error ?? JSON.stringify(body)));
  }
  return { response, body };
}

console.log("Creating invoice on the receiver Fiber node via AgentVault…");
const created = await request("/api/invoices", {
  method: "POST",
  body: JSON.stringify({ amountShannons: amount, description: "AgentVault two-node testnet smoke test" }),
});
const invoiceAddress = created.body.invoiceAddress as string;
const invoicePaymentHash = created.body.paymentHash as string;
if (!invoiceAddress || !invoicePaymentHash) throw new Error("Receiver did not return a complete Fiber invoice");

console.log("Submitting payment from the separate payer Fiber node…");
const submitted = await request("/api/payments", {
  method: "POST",
  body: JSON.stringify({
    invoice: invoiceAddress,
    amount: Number(amount),
    recipient: "agentvault-smoke-test",
    idempotencyKey: "fiber-smoke-" + randomUUID(),
  }),
});
if (submitted.body.status === "ApprovalRequired") {
  throw new Error("The smoke-test amount requires human approval. Lower the approval threshold or increase the test amount within the configured limit.");
}

let payment = submitted.body;
for (let attempt = 0; attempt < 60 && (payment.status === "Created" || payment.status === "Inflight"); attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const status = await request("/api/payments/" + encodeURIComponent(payment.paymentHash));
  payment = status.body;
}
if (payment.status !== "Success") {
  throw new Error("Payer did not confirm Success. Final Fiber status: " + String(payment.status));
}

console.log("Payer confirmed Success:", payment.paymentHash);
const receiver = new FiberSDK({ endpoint: receiverEndpoint, timeout: 15_000 });
const receipt = await receiver.getInvoice({ paymentHash: invoicePaymentHash });
console.log("Receiver invoice status:", receipt.status);
if (String(receipt.status).toLowerCase() !== "paid") {
  throw new Error("Payer says Success but receiver invoice is not Paid. Reconcile before claiming end-to-end success.");
}
console.log("PASS: receiver invoice created, payer payment succeeded, receiver invoice marked Paid.");
