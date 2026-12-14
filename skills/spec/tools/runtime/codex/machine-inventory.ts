import { gitAt } from "../../core/git";
import { participant } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import type { CapacityInventory, CapacityJob, CapacityScope } from "../../crew/worker-authority";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { launchTitle } from "../../launch/title";
import { directRecordTip } from "../../record/ref";
import { readSessionDoc, sessionDocPath, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { RuntimeSession } from "../sessions";
import type { Assignment, Census, Trial } from "./machine-census";
import { trackedRegistry } from "./crew-registry-read";
import { workerHelper } from "./worker-helper";

export function trialRecord({ cwd, runner }: Trial) {
  return trackedRegistry(gitAt(cwd, runner));
}

function registrations(repository: string, trial: Trial) {
  const git = gitAt(repository, trial.runner);
  if (repository !== trial.native.common && directRecordTip(git)?.kind === "absent") return [];
  const record = trackedRegistry(git);
  if (!record) return;
  const registered = [];
  for (const path of record.paths()) {
    if (!path.startsWith(SESSIONS_FOLDER)) continue;
    const row = readSessionDoc(record.doc(path)).doc;
    if (!row || sessionDocPath(row.ref) !== path || !sameSource(row.ref.source, LOCAL_CODEX)) return;
    registered.push(row.ref.source);
  }
  return registered;
}

export function inventory(trial: Trial, scope: CapacityScope) {
  const repositories: CapacityInventory["repositories"] = [];
  for (const repository of scope.repositories) {
    const record = participant(repository);
    const sources = registrations(repository, trial);
    if (!record || !sources || record.launches.length) return;
    const claims = record.claims.map(({ claim }) => claim.ref.source);
    if (claims.some(source => !sameSource(source, LOCAL_CODEX))) return;
    const jobs = [];
    for (const worker of record.workers) {
      const r = reservationOf(worker);
      if (!sameSource(r.source, LOCAL_CODEX) || r.machine !== scope.machine) return;
      const ref = "handle" in worker ? worker.handle.session : worker.session;
      if (ref) jobs.push(ref);
    }
    repositories.push({ repository, claims, registrations: sources, launches: [], jobs });
  }
  return repositories;
}

export interface OutsideWork {
  jobs: Map<string, CapacityJob>;
  recognized: Set<string>;
}

function isAssignment(row: object): row is Assignment { return "repository" in row; }
export function outsideWork(census: Census, sessions: readonly RuntimeSession[]): OutsideWork | undefined {
  const jobs = new Map<string, CapacityJob>();
  const recognized = new Set<string>();
  for (const entry of [...census.assignments, ...census.observers]) {
    const ref = { source: LOCAL_CODEX, id: entry.thread };
    const root = sessions.find(row => sameSession(row.ref, ref));
    const { cwd } = entry;
    if (root && (root.cwd !== cwd || root.parent || root.continuation)) return;
    if (isAssignment(entry)) {
      const name = launchTitle(entry.spec, "execute", entry.phase);
      if (root?.name && /\b(execute|babysit)\b/.test(root.name) && root.name !== name) return;
      jobs.set(sessionKey(ref), { repository: entry.repository, cwd, name, state: root?.attention ? "blocked" : "working" });
    } else if (root?.name && /\b(execute|babysit)\b/.test(root.name)) return;
    if (root) recognized.add(sessionKey(ref));
    for (const row of sessions) {
      if (!workerHelper(row, ref, cwd)) continue;
      // The installer may still identify an unloaded external observer.
      // Never manufacture a root or exempt work under an unseen assignment.
      if (!root && (isAssignment(entry) || row.status !== "idle" || row.attention
        || /\b(execute|babysit)\b/i.test(row.name ?? ""))) return;
      recognized.add(sessionKey(row.ref));
    }
  }
  return { jobs, recognized };
}
