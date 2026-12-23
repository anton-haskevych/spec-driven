import { basename } from "node:path";
import type { CrewDeps, RunFileStore } from "./deps";
import { runIdentity } from "./background-admission";
import { knownWorker } from "./known-worker";
import { readReservations } from "./machine-participants";
import { settleMessage } from "./message-receipt";
import { controllerToken } from "./run-state";
import { observedMessage } from "./worker-followup";

// Looks up the messages of this run that nobody confirmed. One that stays unconfirmed keeps its worker from being closed.
export async function settleMessages(deps: CrewDeps, store: RunFileStore, text: string): Promise<void> {
  const run = deps.machine && runIdentity(store, text, deps.machine.host);
  if (!run) return;
  const { repository, generation } = run;
  const token = controllerToken(text);
  const current = () => controllerToken(store.read() ?? "") === token;
  const waiting = (readReservations(repository) ?? []).flatMap(row => row.state === "owned" && row.handle.reservation.run === basename(store.path)
    && row.handle.reservation.generation === generation && observedMessage(row.handle.reservation) === null ? [row.handle] : []);
  await Promise.all(waiting.map(handle => settleMessage(handle, { directory: deps.machine!.directory(repository), runner: deps.runner, current,
    find: attempt => deps.hosts[handle.session.source.runtime].findSend(knownWorker(handle), attempt) }).catch(() => {})));
}
