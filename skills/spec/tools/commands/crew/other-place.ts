import type { Result } from "../../core/result";
import { runAction } from "../../core/run-action";
import { tell } from "../../crew/actions/message";
import { workerRow } from "../../crew/actions/worker-row";
import { closedWork } from "../../crew/closed-work";
import type { CrewDeps } from "../../crew/deps";
import { traitsOf } from "../../crew/host-traits";
import { MOVE_NOW } from "../../crew/message-text";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { releaseEndedClaims } from "../../crew/settle-ended";
import { knownWorker } from "../../crew/worker-ports";
import { bookkeeping } from "../../hub/change";
import { blockedThere, missingSetup } from "./cloud-objection";
import type { CrewWorkers } from "./crew-workers";
import { RESTART_THEM } from "./launch-in-cloud";
import { leaveCloud } from "./leave-cloud-worker";

// `crew launch` on a phase that a worker of this crew is on in the other place. It goes on where the overseer names it now.

interface Changing { root: string; crews: ProjectCrews; deps: CrewDeps; by: string; workers: CrewWorkers; notes: readonly string[] }

const nameOf = ({ spec, target }: Worker) => `${spec} ${target}`;
const refused = (reason: string) => `crew launch: ${reason}`;

// Undefined: it is in that place already.
export function changePlace(changing: Changing, there: Worker, toCloud: boolean): Promise<string> | string | undefined {
  if (there.cloud) return toCloud ? undefined : bringBack(changing, there);
  if (toCloud) return move(changing, there);
  return there.moveToCloud && staysHere(changing, there);
}

async function bringBack({ root, crews, deps, by, workers, notes }: Changing, there: Worker): Promise<string> {
  const left = await leaveCloud({ crews, deps, by, workers }, there, { why: "back", ...(notes.length && { notes }) });
  if (!left.ok) return refused(left.reason);
  if (!left.value) return `Bringing ${nameOf(there)} back. It has five minutes for a last push, then it goes on here once a slot is free.`;
  await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  return [`${nameOf(there)} is back. It goes on here with the next tick, once a slot is free.`, ...left.value].join("\n");
}

async function move({ root, crews, deps, by, workers, notes }: Changing, there: Worker): Promise<string> {
  const { spec, target, branch = "" } = there, title = nameOf(there);
  const why = missingSetup(root, deps) ?? blockedThere(root, crews, deps, { spec, target, branch }, notes);
  if (why) return refused(`${title} can't move to the cloud: ${why}. It goes on here`);
  // An older version would start the phase here.
  const stopped = bookkeeping.stopPluginsWithoutCloud(crews.hub);
  if (!stopped.ok) return refused(stopped.reason);
  const row = workerRow(crews.store, by, there.id), now = row.read();
  const unsaved = now ? row.save(now, { ...now, moveToCloud: { notes } }) : "its worker is gone";
  if (unsaved !== undefined) return refused(unsaved);
  const lines = [...stopped.value ? [RESTART_THEM] : [], `Moving ${title} to the cloud. The worker here saves and hands off first, then a tick starts it there.`];
  return [...lines, ...await askToHandOff(workers, row, there)].join("\n");
}

// Claude hears the overseer only by its own message.
async function askToHandOff(workers: CrewWorkers, row: ReturnType<typeof workerRow>, there: Worker): Promise<string[]> {
  const byHand = `→ SendMessage "${there.title}": "${MOVE_NOW}"`;
  if (!traitsOf(there).hearsAtWork) return [byHand];
  const ran = await runAction(row, tell(workers, { text: MOVE_NOW, resume: false }));
  return ran.kind === "finished" || (ran.kind === "waiting" && ran.row.message) ? [] : [`It was not told (${"reason" in ran ? ran.reason : ""}). Tell it yourself: crew message ${knownWorker(there).id} "${MOVE_NOW}"`];
}

function staysHere({ crews, by }: Changing, there: Worker): string {
  const unsaved = forgetMove(crews, by, there);
  return unsaved === undefined ? `${nameOf(there)} stays here. If its worker was told to hand off already, the phase starts again here.` : refused(unsaved);
}

function forgetMove({ store }: ProjectCrews, by: string, worker: Worker): string | undefined {
  const { moveToCloud: _, ...rest } = worker;
  return workerRow(store, by, worker.id).save(worker, rest);
}

// It was moved, its worker left already, and the overseer names the place now. What the user said with the move still holds.
export function afterMove(crews: ProjectCrews, by: string, work: { spec: string; phase: string }, toCloud: boolean): Result<readonly string[]> {
  const workers = crews.store.read().workers.filter(({ project }) => project === crews.project), moving = closedWork({ ok: true, value: workers }, []).movesToCloud(work);
  const unsaved = moving && !toCloud ? forgetMove(crews, by, moving.worker) : undefined;
  return unsaved === undefined ? { ok: true, value: moving?.notes ?? [] } : { ok: false, reason: unsaved };
}
