import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import { completeItems } from "./review-delivery";
import { history, requireEvidence } from "./review-history";

type Turns = Awaited<ReturnType<typeof history>>;

// The final review turn grows while the result is delivered. Its user input
// and delegation events remain immutable through delivery and readback.
export async function panelWitness(rpc: ProbeRpc, pickup: Pickup, turns: Turns) {
  requireEvidence(pickup.successor && turns.length && turns.length <= 3);
  const author = await history(rpc, pickup, pickup.outgoing, "author");
  for (const turn of author) await completeItems(rpc, pickup.outgoing, turn);
  const evidence = new Bun.CryptoHasher("sha256");
  evidence.update(JSON.stringify(author));
  for (const [i, turn] of turns.entries()) {
    await completeItems(rpc, pickup.successor, turn);
    const events = turn.items.filter(item => item.type === "subAgentActivity");
    evidence.update(JSON.stringify([turn.id, turn.items[0], events, i < turns.length - 1 && turn.final]));
    for (const event of events) {
      if (event.kind !== "completed") continue;
      const child = event.agentThreadId;
      requireEvidence(typeof child === "string");
      const [report] = await history(rpc, pickup, child, "delivery");
      requireEvidence(report && report.status === "completed" && report.final?.trim());
      await completeItems(rpc, child, report);
      evidence.update(JSON.stringify(report));
    }
  }
  return evidence.digest("hex");
}
