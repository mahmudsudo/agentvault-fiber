export type Policy = {
  perPaymentLimit: number;
  dailyLimit: number;
  approvalThreshold: number;
  allowedRecipients: string[];
  paused: boolean;
};

export function evaluatePayment(
  policy: Policy,
  amount: number,
  recipient: string,
  spentToday: number,
) {
  if (policy.paused) return { allowed: false, reason: "Vault is paused" };
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { allowed: false, reason: "Amount must be a positive safe integer in shannons" };
  }
  if (amount > policy.perPaymentLimit) {
    return { allowed: false, reason: "Per-payment limit exceeded" };
  }
  if (spentToday + amount > policy.dailyLimit) {
    return { allowed: false, reason: "Daily budget exceeded" };
  }
  if (policy.allowedRecipients.length && !policy.allowedRecipients.includes(recipient.trim())) {
    return { allowed: false, reason: "Recipient is not on the allowlist" };
  }
  return { allowed: true, reason: "Payment satisfies vault policy" };
}
