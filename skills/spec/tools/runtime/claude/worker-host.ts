import { digest } from "../../core/digest";
import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import { ranOutOfTime, type AsyncRunner, type RunResult } from "../../core/run";
import { terminalWord } from "../../launch/request";
import { lastPrompt, lastTurnText } from "../../sessions/transcript";
import { sendThrough } from "../gated-send";
import { livenessOf } from "../liveness";
import type { HostSnapshot, KnownWorker, Message, SendAttempt, SendGate, SendLookup, SendOutcome, StartIdentity, StartLookup, StartOutcome, StartRequest, WorkerHost } from "../worker-host";
import { inBackground, parseBackgrounded, startArguments } from "./background";
import { claudeHistory } from "./controller-history";
import { claudeFlags, launchSettings } from "./launch";

export interface ClaudeHostDeps {
  home: string;
  env: Env;
  run: AsyncRunner["run"];
  version(): string | undefined;
  listNow(): HostSnapshot;
  now(): Date;
}

// `claude --bg` can start a session and lose its reply. It has the same name and folder, and was created after the send.
// While `claude --bg` may still run, a session that is not listed yet can still appear.
export function startedJob({ title, cwd, sentAt, others }: StartIdentity, { listed, incomplete }: HostSnapshot, launcherExited: boolean): StartLookup {
  if (incomplete) return { kind: "unknown", reason: incomplete };
  if (!sentAt) return { kind: "unknown", reason: "nobody recorded when it was sent" };
  const found = listed.filter(job => !others?.has(job.id) && job.title === title && job.cwd === cwd && Date.parse(job.createdAt ?? "") >= Date.parse(sentAt));
  if (found.length > 1) return { kind: "unknown", reason: "more than one session matches it" };
  const [worker] = found;
  if (worker) return { kind: "found", worker };
  return launcherExited ? { kind: "absent" } : { kind: "unknown", reason: "its launcher may still be starting it" };
}

const firstLine = (text: string) => text.trim().split("\n")[0] || undefined;
const lost = (error: unknown): RunResult => ({ code: 1, stdout: "", stderr: "no reply: " + String(error) });
const unanswered = (result: RunResult) => ranOutOfTime(result) || result.stderr.startsWith("no reply: ");
const failure = (result: RunResult) => "claude --bg failed: " + (firstLine(result.stderr) ?? "exit " + result.code);

async function start({ env, run, listNow, now }: ClaudeHostDeps, request: StartRequest, gate: SendGate<StartIdentity>): Promise<StartOutcome> {
  const { cwd, title } = request;
  const settings = launchSettings(env);
  if (!settings.ok) return { kind: "not-started", reason: settings.reason };
  if (![cwd, title, request.prompt].every(terminalWord)) return { kind: "not-started", reason: "invalid folder, title or prompt" };
  const identity = { title, cwd, sentAt: now().toISOString() };
  const sent = await sendThrough(gate, identity, () => inBackground(run, cwd, startArguments(request, claudeFlags(settings.value))));
  if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
  const result = await sent.reply.catch(lost);
  const session = result.code === 0 ? parseBackgrounded(result.stdout) : undefined;
  if (session) return { kind: "started", worker: { id: session.id } };
  if (result.code === 0) return { kind: "uncertain", reason: "claude --bg printed no session id: " + (firstLine(result.stdout) ?? "(nothing)") };
  // A plain refusal starts nothing, and its process has exited. One that ran out of time may still have started it.
  const refused = !unanswered(result) && startedJob(identity, listNow(), true).kind === "absent";
  return { kind: refused ? "not-started" : "uncertain", reason: failure(result) };
}

async function remove({ run, listNow }: ClaudeHostDeps, id: string): Promise<Result<true>> {
  await run(["claude", "stop", id]);
  const removed = await run(["claude", "rm", id]);
  const { facts } = listNow().of(id);
  if (removed.code === 0 || (facts.runtime === "claude" && facts.job === "none")) return { ok: true, value: true };
  return { ok: false, reason: "claude rm failed: " + (firstLine(removed.stderr) ?? "exit " + removed.code) };
}

function asleep({ listNow }: ClaudeHostDeps, { id }: KnownWorker) {
  const { facts, sessionId, cwd } = listNow().of(id);
  return facts.runtime === "claude" && facts.job === "settled" && facts.process !== "idle" && livenessOf(facts).kind === "ended" && sessionId && cwd ? { sessionId, cwd } : undefined;
}

// Claude wakes only a session that ended and is still listed. Any other one, and any flag, makes it start a copy.
async function send(deps: ClaudeHostDeps, worker: KnownWorker, { text, resume }: Message, gate: SendGate<SendAttempt>): Promise<SendOutcome> {
  const session = resume ? asleep(deps, worker) : undefined;
  if (!session) return { kind: "not-delivered", reason: "only an ended session that is still listed can be woken" };
  const { sessionId, cwd } = session;
  const attempt = { resume, turns: digest([sessionId]), boundary: digest(lastPrompt(deps.home, sessionId) ?? ""), input: digest(text) };
  const sent = await sendThrough(gate, attempt, () => inBackground(deps.run, cwd, ["--resume", sessionId, text]));
  if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
  const result = await sent.reply.catch(lost);
  const woken = result.code === 0 ? parseBackgrounded(result.stdout)?.id : undefined;
  if (woken === worker.id) return { kind: "delivered" };
  if (woken) {
    const removed = await remove(deps, woken);
    return removed.ok ? { kind: "not-delivered", reason: "Claude started a copy of it, which was removed" }
      : { kind: "uncertain", reason: "Claude started a copy of it, " + woken + ". " + removed.reason };
  }
  const refused = result.code !== 0 && !unanswered(result) && asleep(deps, worker);
  return { kind: refused ? "not-delivered" : "uncertain", reason: result.code === 0 ? "claude --bg printed no session id" : failure(result) };
}

function findSend({ home, listNow }: ClaudeHostDeps, { id }: KnownWorker, { input }: SendAttempt): SendLookup {
  const { sessionId } = listNow().of(id);
  const prompt = sessionId && lastPrompt(home, sessionId);
  return prompt && digest(prompt) === input ? { kind: "found" } : { kind: "unknown", reason: "its conversation does not show the message" };
}

export function claudeHost(deps: ClaudeHostDeps): WorkerHost {
  const { home, listNow, version } = deps;
  return {
    name: "claude",
    version,
    listNow,
    start: (request, gate) => start(deps, request, gate),
    find: async (identity, launcherExited) => startedJob(identity, listNow(), launcherExited),
    async list(known) {
      const { of } = listNow();
      return known.map(({ id }) => of(id));
    },
    send: (worker, message, gate) => send(deps, worker, message, gate),
    findSend: async (worker, attempt) => findSend(deps, worker, attempt),
    stop: ({ id }) => remove(deps, id),
    conversation: async (session, folder) => claudeHistory(home, session, folder),
    lastWords: async ({ id }) => lastTurnText(home, listNow().of(id).sessionId ?? id),
  };
}
