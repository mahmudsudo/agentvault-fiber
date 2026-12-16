import { afterAll, describe, expect, it } from "vitest";
import {
  addLedger, authenticateAgent, claimPayment, createAgent, createApproval,
  decideApproval, getApproval, getLedger, getPolicy, initializeStorage,
  listAgents, listApprovals, persistent, reserveDailyBudget, revokeAgent, setPolicy, updatePayment, updatePaymentRequest,
} from "./storage.js";

describe("AgentVault storage", () => {
  it("initializes development storage and reports its mode", async () => {
    await initializeStorage();
    expect(typeof persistent).toBe("boolean");
  });

  it("creates hashed, independently revocable agent credentials", async () => {
    const created = await createAgent("storage-test-agent");
    expect(created.token).toMatch(/^av_agent_/);
    expect((await authenticateAgent(created.token))?.id).toBe(created.id);
    expect(await authenticateAgent("wrong-token")).toBeNull();
    expect((await listAgents()).some((agent) => agent.id === created.id)).toBe(true);
    expect(await revokeAgent(created.id)).toBe(true);
    expect(await authenticateAgent(created.token)).toBeNull();
  });

  it("persists policy changes through the storage adapter", async () => {
    const before = await getPolicy();
    const changed = { ...before, perPaymentLimit: 12_345, dailyLimit: 45_678, approvalThreshold: 6_789 };
    await setPolicy(changed);
    expect(await getPolicy()).toMatchObject(changed);
    await setPolicy(before);
  });

  it("claims idempotency keys only once", async () => {
    const key = "storage-test-" + crypto.randomUUID();
    expect(await claimPayment(key, "fibt1invoice", "100", "merchant", null)).toBe(true);
    expect(await claimPayment(key, "fibt1invoice", "100", "merchant", null)).toBe(false);
    await updatePaymentRequest(key, "blocked");
  });


  it("reserves daily budget against pending and approval-queued requests", async () => {
    const first = "budget-test-a-" + crypto.randomUUID();
    const second = "budget-test-b-" + crypto.randomUUID();
    await claimPayment(first, "fibt1invoice", "1000", "merchant", null);
    expect(await reserveDailyBudget(first, 1500)).toBe(true);
    await updatePaymentRequest(first, "approval_required");
    await claimPayment(second, "fibt1invoice", "1000", "merchant", null);
    expect(await reserveDailyBudget(second, 1500)).toBe(false);
    await updatePaymentRequest(second, "blocked");
  });

  it("records and decides human approvals exactly once", async () => {
    const key = "approval-test-" + crypto.randomUUID();
    await claimPayment(key, "fibt1invoice", "100", "merchant", null);
    const approval = await createApproval(key, "fibt1invoice", "100", "merchant", null);
    expect((await getApproval(approval.id))?.status).toBe("pending");
    expect(await decideApproval(approval.id, "approved")).toBe(true);
    expect(await decideApproval(approval.id, "rejected")).toBe(false);
    expect((await listApprovals()).some((item) => item.id === approval.id)).toBe(true);
    await updatePaymentRequest(key, "rejected");
  });

  it("links a Fiber payment hash to its durable ledger event", async () => {
    const id = "ledger-test-" + crypto.randomUUID();
    await addLedger({ id, kind: "payment", amount: "100", status: "pending", createdAt: new Date().toISOString() });
    const hash = "0x" + "a".repeat(64);
    await updatePayment(id, "Success", hash);
    const row = (await getLedger(100)).find((item) => item.id === id);
    expect(row?.status).toBe("success");
    expect(row?.reference).toBe(hash);
  });
});
