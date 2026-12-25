import { digest } from "../../core/digest";
import { ranOutOfTime, type AsyncRunner } from "../../core/run";
import type { TerminalResult, TerminalRunner } from "../../core/run-in-terminal";
import { sendThrough } from "../gated-send";
import type { KnownWorker, Message, SendAttempt, SendGate, SendOutcome, StartIdentity, StartOutcome, StartRequest, WorkerHost } from "../worker-host";

export interface CloudHostDeps {
  terminal: TerminalRunner["run"];
  run: AsyncRunner["run"];
}

const ANSWERS_WITHIN_MS = 60_000;

// Something has to follow the id, or half of one would do.
const STARTED = /(?:View:\s+https:\/\/claude\.ai\/code\/|Resume with:\s+claude --teleport )(session_\w+)[?\s]/;

const lastLine = (text: string) => text.trim().split("\n").at(-1)?.trim() || "it said nothing";

// Claude only starts one in a terminal, and shows its conversation there after that. The session goes on when that ends.
// In Auto, because any other mode waits for approvals that nobody gives there.
async function start({ terminal }: CloudHostDeps, { cwd, title, prompt }: StartRequest, gate: SendGate<StartIdentity>): Promise<StartOutcome> {
  const sent = await sendThrough(gate, { title, cwd }, async () => terminal(["claude", "--permission-mode", "auto", "--cloud", prompt], { cwd, timeoutMs: ANSWERS_WITHIN_MS, isEnough: (text) => STARTED.test(text) }));
  if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
  try {
    return outcomeOf(await sent.reply);
  } catch (error) {
    return { kind: "not-started", reason: `claude can't be run: ${error instanceof Error ? error.message : String(error)}` };
  }
}

// One that is called "not started" and runs all the same does no harm: nobody reads its branch.
function outcomeOf({ text, end }: TerminalResult): StartOutcome {
  const id = STARTED.exec(text)?.[1];
  if (id) return { kind: "started", worker: { id } };
  if (end === "too long" || end === "enough") return { kind: "uncertain", reason: `claude --cloud gave no answer in a minute (${lastLine(text)})` };
  return { kind: end.exit === 0 ? "uncertain" : "not-started", reason: `claude --cloud ended without a session: ${lastLine(text)}` };
}

async function send({ run }: CloudHostDeps, { id }: KnownWorker, { text, resume }: Message, gate: SendGate<SendAttempt>): Promise<SendOutcome> {
  if (!/^session_\w+$/.test(id)) return { kind: "not-delivered", reason: `${id} is no session in the cloud` };
  const sent = await sendThrough(gate, { resume, turns: "", boundary: "", input: digest(text) }, () => run(["claude", "-p", text, "--cloud", id], { timeoutMs: ANSWERS_WITHIN_MS }));
  if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
  const result = await sent.reply;
  // Claude only took it. A commit of the worker says whether it arrived.
  if (result.code === 0 && result.stdout.includes("Sent to cloud session")) return { kind: "delivered", turn: id };
  return { kind: result.code === 0 || ranOutOfTime(result) ? "uncertain" : "not-delivered", reason: `claude --cloud: ${lastLine(result.stderr || result.stdout)}` };
}

const ONLY_ITS_BRANCH = "only its branch can tell";

// Claude's cloud starts a session and takes a message. What became of either nobody can ask it, so crew/cloud-observer.ts
// answers that.
export const cloudHost = (deps: CloudHostDeps): WorkerHost => ({
  name: "claude-cloud",
  start: (request, gate) => start(deps, request, gate),
  send: (worker, message, gate) => send(deps, worker, message, gate),
  find: async () => ({ kind: "unknown", reason: ONLY_ITS_BRANCH }),
  list: async (known) => known.map(({ id }) => ({ id, facts: { runtime: "claude-cloud", pushes: { unread: ONLY_ITS_BRANCH } } })),
  findSend: async () => ({ kind: "unknown", reason: ONLY_ITS_BRANCH }),
  // Nobody could prove it, and a message would wake a session that finished.
  stop: async () => ({ ok: true, value: true }),
  lastWords: async () => undefined,
});

export const cloudLink = (session: string): string => `https://claude.ai/code/${session}`;
