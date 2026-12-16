import { FiberSDK } from "@ckb-ccc/fiber";

let client: FiberSDK | undefined;

function sdk(): FiberSDK {
  const endpoint = process.env.FIBER_RPC_URL;
  if (!endpoint) throw new Error("FIBER_RPC_URL is not configured");
  if (!client) client = new FiberSDK({ endpoint, timeout: 15_000 });
  return client;
}

export async function nodeStatus() {
  const info = await sdk().getNodeInfo();
  return {
    connected: true,
    version: info.version,
    pubkey: info.pubkey,
    peers: info.peersCount,
    channels: info.channelCount,
    pendingChannels: info.pendingChannelCount,
  };
}

export async function createInvoice(amountShannons: string, description: string) {
  if (!/^[0-9]+$/.test(amountShannons) || BigInt(amountShannons) <= 0n) {
    throw new Error("Amount must be a positive integer in shannons");
  }
  const paymentPreimage =
    "0x" +
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  return sdk().newInvoice({
    amount: "0x" + BigInt(amountShannons).toString(16),
    currency: "Fibt",
    paymentPreimage,
    description: description.slice(0, 120),
    expiry: "0xe10",
    finalExpiryDelta: "0xdbba00",
  });
}

export async function inspectInvoice(invoice: string) {
  if (!invoice.trim()) throw new Error("Invoice is required");
  const parsed = await sdk().parseInvoice({ invoice: invoice.trim() });
  if (parsed.amount === undefined || parsed.amount === null) {
    throw new Error("Amountless invoices are not supported by this policy flow");
  }
  const rawAmount = String(parsed.amount);
  let amountShannons: bigint;
  try {
    amountShannons = BigInt(rawAmount);
  } catch {
    throw new Error("Fiber returned an invalid invoice amount");
  }
  if (amountShannons <= 0n) throw new Error("Invoice amount must be positive");
  return { amountShannons: amountShannons.toString(), currency: parsed.currency };
}

export async function payInvoice(invoice: string) {
  if (!invoice.trim()) throw new Error("Invoice is required");
  const parsed = await sdk().parseInvoice({ invoice: invoice.trim() });
  const submitted = await sdk().sendPayment({ invoice: invoice.trim() });
  let current = submitted;
  const deadline = Date.now() + 60_000;
  while (
    (current.status === "Created" || current.status === "Inflight") &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    current = await sdk().getPayment({ paymentHash: submitted.paymentHash });
  }
  return {
    paymentHash: current.paymentHash,
    status: current.status,
    fee: current.fee,
    failedError: current.failedError,
    invoice: { amount: parsed.amount, currency: parsed.currency },
  };
}

export async function getPaymentStatus(paymentHash: string) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(paymentHash)) {
    throw new Error("Invalid Fiber payment hash");
  }
  const payment = await sdk().getPayment({ paymentHash });
  return {
    paymentHash: payment.paymentHash,
    status: payment.status,
    fee: payment.fee,
    failedError: payment.failedError,
  };
}
