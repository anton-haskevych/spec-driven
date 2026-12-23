import type { Action } from "../../core/run-action";
import { occupies, type Worker } from "../rules/crews";
import { close, watchLeft, type ClosePorts } from "./close";
import { launch, type LaunchPorts } from "./launch";
import { settleWake, type WakePorts } from "./wake";

export type LookAfterPorts = LaunchPorts & WakePorts & ClosePorts & { hosts: LaunchPorts["hosts"] & WakePorts["hosts"] };

// What any process may do about any worker it finds, whoever started it. It finds out what is true and never sends work.
export function lookAfter(ports: LookAfterPorts): Action<Worker> {
  const actions = { launch: launch(ports), wake: settleWake(ports), close: close(ports), left: watchLeft(ports) };
  return (worker) => {
    if (!occupies(worker)) return actions.left(worker);
    if (worker.wake) return actions.wake(worker);
    return worker.state === "started" ? actions.close(worker) : actions.launch(worker);
  };
}
