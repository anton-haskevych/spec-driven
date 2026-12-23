import { basename } from "node:path";
import type { CrewDeps, RunFileStore } from "./deps";
import { runIdentity } from "./background-admission";
import { knownWorker } from "./known-worker";
import { readReservations } from "./machine-participants";
import { settleMessage } from "./message-receipt";
import { handleOf } from "./reservations-document";
import { controllerToken } from "./run-state";
import { observedMessage } from "./worker-followup";

// Looks up the messages of this run that nobody confirmed. One that stays unconfirmed keeps its worker from being closed.
export async function settleMessages(deps: CrewDeps, store: RunFileStore, text: string): Promise<void> {
  const run = deps.machine && runIdentity(store, text, deps.machine.host);
  if (!run) return;
  const { repository, generation } = run;
  const token = controllerToken(text);
  const current = () => controllerToken(store.read() ?? "") === token;
  const waiting = (readReservations(repository) ?? []).flatMap(row => {
    const handle = handleOf(row);
    const r = handle?.reservation;
    return handle && r?.run === basename(store.path) && r.generation === generation && observedMessage(r) === null ? [handle] : [];
  });
  await Promise.all(waiting.map(handle => settleMessage(handle, { directory: deps.machine!.directory(repository), runner: deps.runner, current,
    find: attempt => deps.hosts[handle.session.source.runtime].findSend(knownWorker(handle), attempt) }).catch(() => {})));
}
