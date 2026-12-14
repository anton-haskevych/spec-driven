import { appendFileSync } from "node:fs";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { JoinedCrewPorts } from "../runtime/codex/joined-crew";
import { processFixture } from "./worker-process-fixture";

export interface RecordedClose {
  file: string;
  generation: string;
  handle?: WorkerHandle;
  receipt?: { handle: WorkerHandle; branch: string; url: string; method: "squash" | "merge"; mergeCommit: string };
  deployment?: { gate: string; mergeCommit: string; status: "pending" | "live" };
}

export function recordedClose(crew: JoinedCrewPorts, evidence: RecordedClose) {
  const { handle, file } = evidence;
  if (!handle?.reservation.heldPr) throw Error("missing PR assignment");
  const tree = processFixture(handle, "yielded");
  const processes = tree.capture();
  if (!processes) throw Error("missing process receipt");
  tree.listing.stdout = tree.parent;
  crew.shutdown = { processes, writerGeneration: evidence.generation, async archive(request) {
    appendFileSync(file, JSON.stringify(request) + "\n");
    return { ok: true, value: { ...request, outcome: "acknowledged" } };
  } };
  crew.simulation = {
    async merge(request) {
      appendFileSync(file, JSON.stringify(request) + "\n");
      throw Error("response lost");
    },
    read: () => structuredClone({ receipt: evidence.receipt, deployment: evidence.deployment }),
  };
  const { number, head } = handle.reservation.heldPr;
  return { report: "PR #" + number + " checked at " + head, actions: [tree.item] };
}
