import { APP_NAMES } from "../../runtime/identity";
import { runAction } from "../../core/run-action";
import { tell } from "../../crew/actions/message";
import { workerRow } from "../../crew/actions/worker-row";
import { closedWork } from "../../crew/closed-work";
import type { CrewDeps } from "../../crew/deps";
import { traitsOf } from "../../crew/host-traits";
import { MOVE_NOW } from "../../crew/message-text";
import type { ProjectCrews } from "../../crew/project-crews";
import type { CloudDestination } from "../../crew/rules/cloud-destination";
import { startRefusal } from "../../crew/rules/takeover";
import { cloudKey, withWorker, type Worker } from "../../crew/rules/crews";
import { releaseEndedClaims } from "../../crew/settle-ended";
import { knownWorker } from "../../crew/worker-identity";
import { blockedThere, missingSetup } from "./cloud-objection";
import type { CrewWorkers } from "./crew-workers";
import { unavailable } from "./cloud-profile";
import { leaveCloud } from "./leave-cloud-worker";

// `crew launch` on a phase that a worker of this crew is on in the other place. It goes on where the overseer names it now.

interface Changing { root: string; crews: ProjectCrews; deps: CrewDeps; by: string; workers: CrewWorkers; notes: readonly string[] }

const nameOf = ({ spec, target }: Worker) => `${spec} ${target}`;
const refused = (reason: string) => `crew launch: ${reason}`;

export function changePlace(changing: Changing, there: Worker, toCloud?: CloudDestination): Promise<string> | string | undefined {
  if (there.cloud) {
    if (!toCloud && there.state === "starting" && there.cloud.profile?.source) return cancelMoving(changing, there);
    if (!toCloud) return bringBack(changing, there);
    const place = APP_NAMES[cloudKey(there.host)];
    return there.host === toCloud.host ? `${nameOf(there)} is already assigned to ${place}.`
      : refused(`${nameOf(there)} is in ${place}. Bring its work back before moving it to ${APP_NAMES[cloudKey(toCloud.host)]}.`);
  }
  if (toCloud && there.moveToCloud?.destination?.host === toCloud.host) return `${nameOf(there)} is already scheduled for ${APP_NAMES[cloudKey(toCloud.host)]}.`;
  if (toCloud) return move(changing, there, toCloud);
  return there.moveToCloud && staysHere(changing, there);
}

function cancelMoving({ crews: { store }, by }: Changing, there: Worker) {
  const saved = store.change(rows => {
    const current = rows.workers.find(w => w.id === there.id);
    const source = rows.workers.find(w => w.id === there.cloud?.profile?.source);
    const problem = startRefusal(rows.runs.find(run => run.id === there.run), by);
    if (problem) return { ok: false, reason: problem };
    if (!source?.moveToCloud || current?.state !== "starting") return { ok: false, reason: "the move changed" };
    const { moveToCloud: _, ...rest } = source;
    return { ok: true, value: withWorker(rows, rest) };
  });
  return saved.ok ? `Move cancelled for ${nameOf(there)}. Nothing was sent.` : refused(saved.reason);
}

async function bringBack({ root, crews, deps, by, workers, notes }: Changing, there: Worker): Promise<string> {
  const left = await leaveCloud({ crews, deps, by, workers }, there, { why: "back", ...(notes.length && { notes }) });
  if (!left.ok) return refused(left.reason);
  if (!left.value) return `Bringing ${nameOf(there)} back. It has five minutes for a last push, then it goes on here once a slot is free.`;
  await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  return [`${nameOf(there)} is back. It goes on here with the next tick, once a slot is free.`, ...left.value].join("\n");
}

async function move({ root, crews, deps, by, workers, notes }: Changing, there: Worker, destination: CloudDestination): Promise<string> {
  const { spec, target, branch = "" } = there, title = nameOf(there);
  const why = unavailable(destination.host, deps) ?? missingSetup(root, deps) ?? blockedThere(root, crews, deps, { spec, target, branch, host: destination.host });
  if (why) return refused(`${title} can't move to the cloud: ${why}. It goes on here`);
  const row = workerRow(crews.store, by, there.id);
  const unsaved = row.save(there, { ...there, moveToCloud: { notes, destination } });
  if (unsaved !== undefined) return refused(unsaved);
  const lines = [`Moving ${title} to the cloud. The worker here saves and hands off first, then a tick starts it there.`];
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

export function afterMove(crews: ProjectCrews, work: { spec: string; phase: string }) {
  const workers = crews.store.read().workers.filter(({ project }) => project === crews.project);
  return closedWork({ ok: true, value: workers }, []).movesToCloud(work);
}
