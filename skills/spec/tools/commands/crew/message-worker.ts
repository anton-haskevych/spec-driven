import { join } from "node:path";
import { parseArgs } from "node:util";
import { branchOrEmpty, gitAt } from "../../core/git";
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
import { whyNotToCloud } from "../../crew/rules/writing-to-cloud";
import { knownWorker } from "../../crew/worker-identity";
import { SPEC_NAME } from "../../launch/title";
import { describeLiveness } from "../../runtime/liveness";
import type { Message } from "../../runtime/worker-host";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";
import { boardObserver } from "./observe-board";
import { sendBeforeStart } from "./send-before-start";
import { secondLook } from "./second-look";
import { startCheck } from "./start-check";
import { confirmedBy } from "./confirmed-by";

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
  const name = knownWorker(worker).id;
  const unheard = worker.cloud && whyNotToCloud(worker, name);
  if (unheard) return `crew message: ${unheard}`;
  if (worker.message) return `crew message: nobody knows yet whether the last message to ${name} arrived. The next tick checks it. Don't send it again`;
  const against = whyNot(worker, resume, deps) ?? await onlyByHand(worker, workers);
  if (against) return against;
  if (resume && !occupies(worker) && worker.kind === "execute" && !worker.cloud) {
    const check = startCheck({ root, deps, request: { subCommand: "execute", spec: worker.spec, target: worker.target, notes: [], hold: false } });
    const unsent = await sendBeforeStart({ root, deps, spec: worker.spec, phase: worker.target });
    const reason = await secondLook({ root, crews, deps, observe: boardObserver(root, deps), check, unsent }, worker);
    if (reason) return "crew message: " + (typeof reason === "string" ? reason : reason.reason);
  }
  const plugin = deps.plugin();
  if (!plugin.ok) return `crew message: ${plugin.reason}`;
  const words = messageTo(worker, { text, resume, plugin: plugin.value });
  let action = worker.cloud ? undefined : tell(workers, words);
  const ran = await runAction(row, current => {
    if (action) return action(current);
    const seen = confirmedBy(current, crews, deps);
    if (!seen.ok) return async () => ({ kind: "wait", reason: seen.reason });
    const against = whyNotToCloud(current, name, seen.value.confirmed);
    if (against) return async () => ({ kind: "wait", reason: against });
    action = tell(workers, words, seen.value);
    return action(current);
  });
  if (ran.kind === "refused") return `crew message: ${ran.reason}`;
  const { message } = ran.row ?? {};
  if (ran.kind === "finished") return `${name} has the message and works again`;
  if (message?.accepted && message.number !== undefined) return `Sent to ${name} as message ${message.number}. It hears it between its turns and confirms it with a commit, and the ticks watch for that`;
  if (message?.accepted) return `Accepted by ${name} · ${resume ? "resumed" : "steered"} turn ${message.accepted}`;
  return message ? `crew message: nobody knows whether ${name} got it (${ran.reason}). The next tick checks it. Don't send it again` : `crew message: ${ran.reason}`;
}

function whyNot(worker: Worker, resume: boolean, deps: CrewDeps): string | undefined {
  const { title, cwd, branch } = worker;
  if (occupies(worker)) return undefined;
  if (!resume) return `crew message: ${title} has ended. Add --resume to wake it`;
  const now = cwd === undefined ? undefined : branchOrEmpty(gitAt(cwd, deps.runner));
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
