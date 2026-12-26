import type { Result } from "../../core/result";
import type { Action } from "../../core/run-action";
import { changedInstructions } from "../message-text";
import type { ForWorker } from "../overseer/worker-instructions";
import type { Worker } from "../rules/crews";
import { whyNotToCloud } from "../rules/writing-to-cloud";
import { settleMessage, tell, type MessagePorts } from "./message";

export interface InstructionPorts extends MessagePorts {
  instructionsFor(worker: Worker): Result<ForWorker>;
  // Whose words they are.
  person: string;
  // The newest message this cloud worker confirmed.
  confirmedBy(worker: Worker): Result<{ confirmed: number; boundary: string }>;
}

const waits = (reason: string) => async () => ({ kind: "wait", reason } as const);

// Tells a worker that hears its overseer at work what changed for it, once. Another process may have told it meanwhile, so
// what is said is worked out from the row it finds, after an earlier message was settled.
export function tellInstructions(ports: InstructionPorts): Action<Worker> {
  const settle = settleMessage(ports);
  let telling: Action<Worker> | undefined;
  return (worker) => {
    if (telling) return telling(worker);
    if (worker.message) return settle(worker);
    const now = ports.instructionsFor(worker);
    if (!now.ok) return waits(now.reason);
    const { change, ids: instructions, lines } = now.value;
    if (!change) return undefined;
    const seen = worker.cloud && ports.confirmedBy(worker);
    if (seen && !seen.ok) return waits(seen.reason);
    const confirmed = seen?.value.confirmed;
    const against = confirmed === undefined ? undefined : whyNotToCloud(worker, ports.known(worker).id, confirmed);
    if (against) return waits(against);
    telling = tell(ports, { text: changedInstructions(worker, { change, lines }, ports.person), resume: false }, {
      also: (row, sent) => ({ ...row, message: { ...sent, ...row.message, instructions } }), ...seen?.value });
    return telling(worker);
  };
}
