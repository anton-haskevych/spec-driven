import type { Action } from "../../core/run-action";
import { occupies, type Worker } from "../rules/crews";
import { close, watchLeft, type ClosePorts } from "./close";
import { settleLaunch, type RecoveryPorts } from "./launch";
import { settleMessage, type MessagePorts } from "./message";

export type LookAfterPorts = RecoveryPorts & MessagePorts & ClosePorts & { hostOf(worker: Worker): ReturnType<RecoveryPorts["hostOf"]> & ReturnType<MessagePorts["hostOf"]> };

// What any process may do about any worker it finds, whoever started it. It finds out what is true and never sends work.
export function lookAfter(ports: LookAfterPorts): Action<Worker> {
  const actions = { launch: settleLaunch(ports), message: settleMessage(ports), close: close(ports), left: watchLeft(ports) };
  return (worker) => {
    if (!occupies(worker)) return actions.left(worker);
    if (worker.message) return actions.message(worker);
    return worker.state === "started" ? actions.close(worker) : actions.launch(worker);
  };
}
