import { join } from "node:path";
import { capacityLock } from "./capacity-lock";
import type { CrewDeps, RunFileStore } from "./deps";
import { machineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { capacityFrom } from "./ordinary-capacity";
import { readCodex } from "./gather-liveness";
import { executionRoom } from "./reservations";
import { pendingPause } from "./run-authority";
import { controllerToken, parseRunFile } from "./run-state";
import { slotAdmission } from "./slot-admission";
import { handleOf } from "./reservations-document";
import { sameWorker, type WorkerHandle } from "./worker-ownership";

export interface ResumeContext { directory: string; store: RunFileStore; deps: CrewDeps }

export async function prepareResume({ directory, deps, store }: ResumeContext, handle: WorkerHandle, controller: string) {
  const r = handle.reservation;
  const index = machineIndex(directory);
  if (!index || index.machine !== r.machine || index.machine !== deps.machine?.host
    || store.path !== join(r.repository, "spec-board", "crew", r.run)
    || (index.claudeHome && index.claudeHome !== deps.claudeHome)) throw Error("Resume membership changed");
  const codex = await readCodex(deps, participants(index, "ordinary"), other => other.launchKey !== r.launchKey);
  return (key: string, save: () => void) => {
    const lock = capacityLock(directory, true);
    if (!lock) throw Error("Resume capacity decision in progress");
    try {
      const text = store.read();
      if (!text || controllerToken(text) !== controller || pendingPause(store, text)) throw Error("Resume controller changed");
      const current = () => lock.current() && machineIndex(directory)?.revision === index.revision
        && store.read() === text && !pendingPause(store, text);
      const records = participants(index, "ordinary");
      const workers = records?.workers.get(r.repository);
      const own = workers?.find(row => { const saved = handleOf(row); return saved && sameWorker(handle, saved); });
      if (!records || !workers || !own || !current()) throw Error("Resume reservation changed");
      const counted = capacityFrom(index, r, deps, parseRunFile(text).caps, records, undefined, undefined, codex);
      if (!counted.ok) throw Error(counted.reason);
      const room = executionRoom({ run: counted.value, workers: workers.filter(row => row !== own) }, index.machine);
      const slots = slotAdmission(index, records, current);
      const decision = slots.enter(r, r.target, room, { key, launchKey: r.launchKey });
      if (!decision.ok) throw Error("No capacity to resume this worker · " + decision.reason);
      if (!current()) throw Error("Resume authority changed");
      save();
      slots.consume(key);
    } finally { lock.release(); }
  };
}
