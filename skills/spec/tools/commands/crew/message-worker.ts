import { join } from "node:path";
import { parseArgs } from "node:util";
import { gitAt } from "../../core/git";
import { runAction } from "../../core/run-action";
import { lookAfter } from "../../crew/actions/look-after";
import { tell } from "../../crew/actions/message";
import { workerRow } from "../../crew/actions/worker-row";
import type { CrewDeps } from "../../crew/deps";
import { traitsOf } from "../../crew/host-traits";
import { FROM_OVERSEER, sitterGoesOn, STARTUP, type Plugin } from "../../crew/message-text";
import { crewOn, workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { isSession, occupies, type Worker } from "../../crew/rules/crews";
import { startRefusal, strangerRefusal } from "../../crew/rules/takeover";
import { knownWorker } from "../../crew/worker-ports";
import { SPEC_NAME } from "../../launch/title";
import { describeLiveness } from "../../runtime/liveness";
import type { Message } from "../../runtime/worker-host";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";
import { confirmedBy } from "./leave-cloud-worker";

// `crew message`: the overseer writes to one of its workers, and wakes one that ended when it says so.

export const MESSAGE_USAGE = 'crew message <id> "<text>" [--resume] [--spec <spec>]';

export async function messageWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const request = parseMessage(args);
  if (!request) return `usage: ${MESSAGE_USAGE}`;
  const { id, text, resume, spec } = request;
  const by = ownSessionId(deps.env) ?? "";
  const rows = crews.store.read();
  const run = crewOn(rows, crews, spec);
  // A crew that is paused may still tell its workers something, but wakes nobody.
  const refused = resume ? startRefusal(run, by) : strangerRefusal(run, by);
  if (!run || refused) return `crew message: ${refused}`;
  const worker = workersOfRun(rows, run).findLast((each) => each.session !== undefined && (isSession(each, id) || knownWorker(each).id === id));
  if (!worker) return `crew message: ${id} is no worker of this crew`;
  return send({ root, crews, deps, by, worker, resume, text });
}

interface Sending {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  by: string;
  worker: Worker;
  resume: boolean;
  text: string;
}

async function send({ root, crews, deps, by, worker: { id, title }, resume, text }: Sending): Promise<string> {
  const workers = crewWorkers(crews, root, deps);
  const row = workerRow(crews.store, by, id);
  // An end nobody saved yet is saved first, with what it made.
  await runAction(row, lookAfter(workers));
  const worker = row.read();
  if (!worker) return `crew message: ${title} is gone`;
  const name = knownWorker(worker).id, unheard = worker.cloud && whyNotToCloud(worker, name, confirmedBy(worker, crews, deps));
  if (unheard) return `crew message: ${unheard}`;
  if (worker.message) return `crew message: nobody knows yet whether the last message to ${name} arrived. The next tick checks it. Don't send it again`;
  const against = whyNot(worker, resume, deps) ?? await onlyByHand(worker, workers);
  if (against) return against;
  const plugin = deps.plugin();
  if (!plugin.ok) return `crew message: ${plugin.reason}`;
  const ran = await runAction(row, tell(workers, messageTo(worker, { text, resume, plugin: plugin.value }), worker.cloud && { confirmed: confirmedBy(worker, crews, deps) }));
  if (ran.kind === "refused") return `crew message: ${ran.reason}`;
  const { message } = ran.row ?? {};
  if (ran.kind === "finished") return `${name} has the message and works again`;
  if (message?.accepted && message.number !== undefined) return `Sent to ${name} as message ${message.number}. It hears it between its turns and confirms it with a commit, and the ticks watch for that`;
  if (message?.accepted) return `Accepted by ${name} · ${resume ? "resumed" : "steered"} turn ${message.accepted}`;
  return message ? `crew message: nobody knows whether ${name} got it (${ran.reason}). The next tick checks it. Don't send it again` : `crew message: ${ran.reason}`;
}

// One message is on its way at a time. A higher number would hide that an answer got lost.
function whyNotToCloud({ title, cloud, message, ...worker }: Worker, name: string, confirmed: number): string | undefined {
  const answer = cloud?.question?.answerNumber;
  if (!occupies(worker)) return `${title} is closed for good. Launch its phase again instead`;
  if (cloud?.leaves) return `${title} was told to stop, and nobody writes to it any more`;
  if (message) return `not sent. ${name} has not confirmed message ${message.number ?? ""} yet. Say it again once a tick shows that it did`;
  return answer !== undefined && answer > confirmed ? `not sent. The answer to its question got lost and goes out again with the next tick. Say it after that` : undefined;
}

function whyNot(worker: Worker, resume: boolean, deps: CrewDeps): string | undefined {
  const { title, cwd, branch } = worker;
  if (occupies(worker)) return undefined;
  if (!resume) return `crew message: ${title} has ended. Add --resume to wake it`;
  const now = cwd === undefined ? undefined : gitAt(cwd, deps.runner).out(["branch", "--show-current"]);
  return now?.ok && (branch === undefined || now.value === branch) ? undefined : `crew message: ${title} can't go on: its folder is gone or on another branch. Start a new worker instead`;
}

// Claude wakes a session only once its process is gone. Until then only the overseer's own SendMessage reaches it.
async function onlyByHand(worker: Worker, { liveness, seen }: Pick<ReturnType<typeof crewWorkers>, "liveness" | "seen">): Promise<string | undefined> {
  if (traitsOf(worker).hearsAtWork) return undefined;
  const now = await liveness(worker);
  if (now.kind === "unknown") return `crew message: the worker ${describeLiveness(now)}. The next tick checks it again`;
  return now.kind === "running" || seen.get(worker.id)?.turnEnded ? `Not sent. ${knownWorker(worker).id} still has its session → SendMessage "${worker.title}"` : undefined;
}

function messageTo({ kind, host, spec, target, launch, enteredAt, claimedAt }: Worker, { text, resume, plugin }: Pick<Sending, "text" | "resume"> & { plugin: Plugin }): Message {
  if (resume && kind === "babysit") return { resume, text: `${FROM_OVERSEER}${sitterGoesOn({ host, spec, target, hold: !!launch?.hold }, plugin)}\n${text}`, skill: join(plugin.root, "skills/spec/SKILL.md") };
  const begins = resume && enteredAt === undefined && claimedAt === undefined;
  return { resume, text: FROM_OVERSEER + (begins ? `${STARTUP}\n` : "") + text };
}

function parseMessage(args: readonly string[]) {
  try {
    const { values: { spec, resume = false }, positionals: [id, text, ...extra] } = parseArgs({ args: [...args], allowPositionals: true, options: { resume: { type: "boolean" }, spec: { type: "string" } } });
    return id && text?.trim() && !extra.length && (spec === undefined || SPEC_NAME.test(spec)) ? { id, text, resume, spec } : undefined;
  } catch {
    return undefined;
  }
}
