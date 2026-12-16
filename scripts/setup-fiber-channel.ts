import "dotenv/config";
import { FiberSDK } from "@ckb-ccc/fiber";

const payerEndpoint = process.env.FIBER_PAYER_RPC_URL;
const receiverEndpoint = process.env.FIBER_RECEIVER_RPC_URL;
const receiverAddress = process.env.FIBER_RECEIVER_P2P_ADDRESS;
const receiverPubkey = process.env.FIBER_RECEIVER_PUBKEY;
const payerFunding = process.env.FIBER_PAYER_FUNDING_AMOUNT_HEX ?? "0xba43b7400";
const receiverFunding = process.env.FIBER_RECEIVER_FUNDING_AMOUNT_HEX ?? "0x2540be400";

if (!payerEndpoint || !receiverEndpoint || !receiverAddress || !receiverPubkey) {
  throw new Error("Set both RPC endpoints, FIBER_RECEIVER_P2P_ADDRESS and FIBER_RECEIVER_PUBKEY in .env");
}

const payer = new FiberSDK({ endpoint: payerEndpoint, timeout: 20_000 });
const receiver = new FiberSDK({ endpoint: receiverEndpoint, timeout: 20_000 });

async function waitReady(client: FiberSDK, pubkey: string, label: string) {
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    const channels = await client.listChannels();
    const channel = channels.find((item) =>
      item.pubkey.replace(/^0x/, "") === pubkey.replace(/^0x/, "") &&
      item.state.stateName === "ChannelReady",
    );
    if (channel) {
      console.log(label + " channel is ChannelReady:", channel.channelId);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(label + " channel did not reach ChannelReady within five minutes");
}

const payerInfo = await payer.getNodeInfo();
const receiverInfo = await receiver.getNodeInfo();
console.log("Payer node:", payerInfo.pubkey);
console.log("Receiver node:", receiverInfo.pubkey);
if (receiverInfo.pubkey.toLowerCase() !== receiverPubkey.toLowerCase()) {
  throw new Error("FIBER_RECEIVER_PUBKEY does not match the receiver node's reported pubkey");
}

console.log("Connecting payer to receiver peer…");
await payer.connectPeer({ address: receiverAddress, save: true });

console.log("Opening payer-funded side of channel…");
const temporaryChannelId = await payer.openChannel({
  pubkey: receiverInfo.pubkey,
  fundingAmount: payerFunding,
  public: true,
});

console.log("Accepting receiver-funded side of channel…");
await receiver.acceptChannel({
  temporaryChannelId,
  fundingAmount: receiverFunding,
});

console.log("Waiting for on-chain funding confirmation and ChannelReady on both nodes…");
await Promise.all([
  waitReady(payer, receiverInfo.pubkey, "Payer"),
  waitReady(receiver, payerInfo.pubkey, "Receiver"),
]);
console.log("Both Fiber nodes report ChannelReady. You can now run npm run fiber:smoke.");
