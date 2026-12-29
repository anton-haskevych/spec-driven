import { digest } from "../../core/digest";
import type { Looked } from "../../crew/actions/tick";
import type { CloudSight } from "../../crew/cloud-observer";
import type { CrewDeps } from "../../crew/deps";
import { quietDeadline, QUIET_MINUTES, reportsSilence } from "../../crew/rules/cloud-times";
import { occupies, type Worker } from "../../crew/rules/crews";
import { needOf } from "../../crew/rules/worker-need";
import { needLines, waitingLine } from "../../crew/tick-step";
import { knownWorker } from "../../crew/worker-identity";
import { cloudAddress } from "./launch-in-cloud";
import type { CrewWorkers } from "./crew-workers";

export function quietNotices(own: readonly Worker[], sight: CloudSight, deps: CrewDeps, now: number) {
  const notices = new Map<string, string>();
  for (const worker of own) {
    const { cloud, spec, target } = worker;
    if (!cloud || !reportsSilence(worker) || !occupies(worker)) continue;
    const branch = sight.branch(worker);
    if (!branch.ok) continue;
    const due = quietDeadline(worker, branch.value);
    if (due === undefined || now < due) continue;
    const key = digest([worker.id, due, branch.value.tip]);
    notices.set(key, `Needs you: ${spec} phase ${target} has been quiet for at least ${QUIET_MINUTES} minutes. It may need you. ${cloudAddress(worker, deps)}`);
  }
  return notices;
}

export function needsOf(worker: Worker, looked: readonly Looked[], { seen }: Pick<CrewWorkers, "seen">): string[] {
  const { id, title, state, message, astray, closing } = worker;
  const named = { id: knownWorker(worker).id, title };
  if (astray) return [`Needs you: ${title} · ${named.id} ${closing?.takenOver ? "still runs, and the user gave its phase to another session" : "was resumed after it ended, and its place was taken"}. Close that session`];
  if (!occupies(worker) || state === "starting") return [];
  if (worker.cloud?.waitingFor) return needLines(named, worker, { kind: "person", waitingFor: worker.cloud.waitingFor });
  const ran = looked.find((each) => each.worker.id === id)?.ran;
  if (ran?.kind === "failed") return [waitingLine(named, ran.reason)];
  const settling = state === "uncertain" || message;
  if (worker.cloud && (message || (state === "uncertain" && reportsSilence(worker)))) return [];
  if (settling) return ran?.kind === "waiting" ? [waitingLine(named, ran.reason)] : [];
  const now = seen.get(id);
  return now ? needLines(named, worker, needOf(now)) : [];
}
