import type { Result } from "../../core/result";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import type { CrewDeps } from "../../crew/deps";
import { instructionLines } from "../../crew/overseer/briefing";
import { instructionsOf } from "../../crew/overseer/instruction-store";
import { workerRow } from "../../crew/actions/worker-row";
import { forWorker, phasesOfGroup } from "../../crew/overseer/worker-instructions";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, type CrewRun, type Worker } from "../../crew/rules/crews";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";

// `crew instructions`: what counts now, for a worker about its phase and for a person who asks what the crew is held to.

export const INSTRUCTIONS_USAGE = "crew instructions [<spec> [<phase or group>]]";

export function showInstructions(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): string {
  const [spec, part, ...more] = args;
  if (more.length || args.some((word) => word.startsWith("-")) || (spec !== undefined && !SPEC_NAME.test(spec))) return `usage: ${INSTRUCTIONS_USAGE}`;
  const asking = part === undefined ? undefined : workerAsking({ spec, part }, crews, deps);
  if (asking) return readByWorker(root, asking, crews, deps);
  const open = crews.store.read().runs.filter(({ commonDir, state }) => commonDir === crews.commonDir && state !== "finished");
  if (spec === undefined) return open.flatMap((run) => [`Crew on ${run.spec ?? "the whole board"}:`, ...orNone(instructionLines(rowsOf(crews, run), "overseer"))]).join("\n") || "crew instructions: no crew is open here";
  // The crew of the whole board works on it when it has none of its own.
  const run = open.find((each) => each.spec === spec) ?? open.find((each) => each.spec === undefined);
  if (!run) return `crew instructions: no crew works on ${spec}`;
  const rows = rowsOf(crews, run);
  if (part === undefined) return orNone(instructionLines(rows.filter((row) => row.spec === undefined || row.spec === spec), "overseer")).join("\n");
  const phases = phasesOf(root, spec, part, deps);
  return phases.ok ? orNone(instructionLines(rows, { spec, phases: phases.value })).join("\n") : `crew instructions: ${phases.reason}`;
}

// The worker of a crew that asks about its own work.
function workerAsking({ spec, part }: { spec: string | undefined; part: string }, { store }: ProjectCrews, { env }: CrewDeps): Worker | undefined {
  const own = ownSessionId(env);
  const isAbout = ({ kind, target }: Worker) => kind === "execute" ? target === normalizePhaseHint(part) : target.toLowerCase() === part.toLowerCase();
  return own === undefined ? undefined : store.read().workers.find((worker) => worker.state === "started" && worker.run !== undefined && worker.spec === spec && isAbout(worker) && isSession(worker, own));
}

// Its asking is the only proof that a Claude worker heard of a change. When it can't be saved, it is only told once more.
function readByWorker(root: string, worker: Worker, { hub, store }: ProjectCrews, deps: CrewDeps): string {
  const now = forWorker(hub, root, deps, worker);
  if (!now.ok) return `crew instructions: ${now.reason}`;
  const { ids, lines, change } = now.value;
  if (change && !worker.message) workerRow(store, worker.session ?? "", worker.id).save(worker, { ...worker, knownInstructions: ids });
  return orNone(lines).join("\n");
}

const orNone = (lines: string[]) => lines.length ? lines : ["No instructions."];

function rowsOf({ hub }: ProjectCrews, { id }: CrewRun) {
  const rows = instructionsOf(hub, id);
  if (!rows.ok) throw Error(rows.reason);
  return rows.value;
}

function phasesOf(root: string, spec: string, part: string, deps: CrewDeps): Result<string[]> {
  if (isPhaseId(part)) return { ok: true, value: [normalizePhaseHint(part)] };
  return phasesOfGroup(root, deps, spec, part);
}
