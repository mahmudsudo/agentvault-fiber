import { FiberSDK } from "@ckb-ccc/fiber";

let receiverClient: FiberSDK | undefined;
let payerClient: FiberSDK | undefined;

function receiver(): FiberSDK {
  const endpoint = process.env.FIBER_RECEIVER_RPC_URL ?? process.env.FIBER_RPC_URL;
  if (!endpoint) throw new Error("FIBER_RECEIVER_RPC_URL is not configured");
  if (!receiverClient) receiverClient = new FiberSDK({ endpoint, timeout: 15_000 });
  return receiverClient;
}
function payer(): FiberSDK {
  const endpoint = process.env.FIBER_PAYER_RPC_URL ?? process.env.FIBER_RPC_URL;
  if (!endpoint) throw new Error("FIBER_PAYER_RPC_URL is not configured");
  if (!payerClient) payerClient = new FiberSDK({ endpoint, timeout: 15_000 });
  return payerClient;
}

export async function nodeStatus() {
  const [receiveInfo, payInfo] = await Promise.all([receiver().getNodeInfo(), payer().getNodeInfo()]);
  if (receiveInfo.pubkey.toLowerCase() === payInfo.pubkey.toLowerCase()) {
    throw new Error("Receiver and payer must be separate Fiber node identities");
  }
  return {
    connected: true,
    receiver: { version: receiveInfo.version, pubkey: receiveInfo.pubkey, peers: receiveInfo.peersCount, channels: receiveInfo.channelCount, pendingChannels: receiveInfo.pendingChannelCount },
    payer: { version: payInfo.version, pubkey: payInfo.pubkey, peers: payInfo.peersCount, channels: payInfo.channelCount, pendingChannels: payInfo.pendingChannelCount },
    version: payInfo.version,
    pubkey: payInfo.pubkey,
    peers: payInfo.peersCount,
    channels: payInfo.channelCount,
    pendingChannels: payInfo.pendingChannelCount,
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
  return receiver().newInvoice({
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
  const parsed = await payer().parseInvoice({ invoice: invoice.trim() });
  if (parsed.amount === undefined || parsed.amount === null) {
    throw new Error("Amountless invoices are not supported by this policy flow");
  }
  const rawAmount = String(parsed.amount);
  let amountShannons: bigint;
  try { amountShannons = BigInt(rawAmount); }
  catch { throw new Error("Fiber returned an invalid invoice amount"); }
  if (amountShannons <= 0n) throw new Error("Invoice amount must be positive");
  return { amountShannons: amountShannons.toString(), currency: parsed.currency, paymentHash: parsed.data.paymentHash };
}

export async function payInvoice(invoice: string) {
  const parsed = await payer().parseInvoice({ invoice: invoice.trim() });
  const submitted = await payer().sendPayment({ invoice: invoice.trim() });
  let current = submitted;
  const deadline = Date.now() + 60_000;
  while ((current.status === "Created" || current.status === "Inflight") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    current = await payer().getPayment({ paymentHash: submitted.paymentHash });
  }
  let receiverReceipt: string | undefined;
  if (current.status === "Success") {
    try {
      const receipt = await receiver().getInvoice({ paymentHash: parsed.data.paymentHash });
      receiverReceipt = String(receipt.status);
    } catch {
      receiverReceipt = "unavailable";
    }
  }
  return {
    paymentHash: current.paymentHash,
    status: current.status,
    fee: current.fee,
    failedError: current.failedError,
    receiverReceipt,
    invoice: { amount: parsed.amount, currency: parsed.currency, paymentHash: parsed.data.paymentHash },
  };
}

export async function getPaymentStatus(paymentHash: string) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(paymentHash)) throw new Error("Invalid Fiber payment hash");
  const payment = await payer().getPayment({ paymentHash });
  let receiverReceipt: string | undefined;
  if (payment.status === "Success") {
    try {
      const receipt = await receiver().getInvoice({ paymentHash });
      receiverReceipt = String(receipt.status);
    } catch {
      receiverReceipt = "unavailable";
    }
  }
  return {
    paymentHash: payment.paymentHash,
    status: payment.status,
    fee: payment.fee,
    failedError: payment.failedError,
    receiverReceipt,
  };
}
