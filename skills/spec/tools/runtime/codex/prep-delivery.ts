import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { LaunchEvidence } from "../../launch/interactive";
import { launchTitle } from "../../launch/title";
import type { VerifyLease } from "../../workspaces/coordination";
import type { SessionRef } from "../sessions";
import { codexSession, nativeRoot } from "./decode";
import { connectInteractivePort, type InteractiveNative } from "./interactive-port";
import { openCodexTerminal } from "./interactive-terminal";
import { advancePrep, type reservePrep } from "./prep-reservation";
import { localDaemon } from "./probe";

type Attempt = NonNullable<ReturnType<typeof reservePrep>>;
interface Delivery {
  attempt: Attempt;
  native: InteractiveNative;
  runner: Runner;
  installation: LaunchEvidence["installation"];
  verify: VerifyLease;
  ready(root?: SessionRef): Promise<boolean>;
}

function plan({ attempt, installation }: Delivery): Parameters<typeof openCodexTerminal>[2] {
  const { cwd, spec } = attempt.pin;
  return {
    kind: "thread-plan", start: { cwd }, name: launchTitle(spec, "prep"),
    target: { mode: "prep", spec, cwd, installation },
    input: [{ type: "text", text: "prep " + spec }, { type: "skill", name: "spec", path: installation.skill }],
  };
}

export async function sendPrep(delivery: Delivery) {
  const { attempt, runner, native, ready, verify } = delivery;
  const { endpoint, sender: own } = attempt.pin;
  const connected = await connectInteractivePort({ endpoint, own, beforeStart: ready, async bindRoot(receiver) {
    if (!await ready(receiver) || !verify().ok) return false;
    return advancePrep(attempt, { receiver }, runner);
  }, acknowledged: turn => advancePrep(attempt, { acknowledged: turn }, runner) }, native);
  if (!connected.ok) return false;
  try {
    const sent = await openCodexTerminal(connected.value, attempt.id, plan(delivery), verify, () => !!attempt.receiver);
    return sent.ok;
  } finally { connected.value.close(); }
}

function firstTurn(value: unknown, delivery: Delivery) {
  const { receiver, pin } = delivery.attempt;
  const thread = isRecord(value) && value.thread;
  const expected = plan(delivery);
  if (!receiver || !isRecord(thread) || !nativeRoot(thread) || thread.ephemeral !== false || thread.name !== expected.name
    || !Array.isArray(thread.turns) || thread.turns.length !== 1) return;
  const session = codexSession(value, receiver.id, LOCAL_CODEX, new Date().toISOString());
  if (!session.ok || session.value.status !== "busy" || session.value.cwd !== pin.cwd || session.value.attention) return;
  const [turn] = thread.turns;
  if (!isRecord(turn) || typeof turn.id !== "string" || !turn.id.trim() || turn.status !== "inProgress"
    || !Array.isArray(turn.items)) return;
  const [message, ...rest] = turn.items;
  if (!isRecord(message) || typeof message.id !== "string" || !message.id.trim() || message.type !== "userMessage"
    || rest.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)
    || !isDeepStrictEqual(message.content, expected.input)) return;
  return { turn: turn.id, message: message.id };
}

export async function observePrep(delivery: Delivery) {
  const { attempt, runner, native, ready, verify } = delivery;
  const { receiver, pin } = attempt;
  if (!receiver || native.env.CODEX_HOME || !await ready(receiver)) return;
  const daemon = await localDaemon(native.runner);
  if (!daemon.ok || daemon.value.socketPath !== pin.endpoint || !verify().ok) return;
  const connection = await native.connect(pin.endpoint);
  if (!connection.ok) return;
  const threadId = receiver.id;
  try {
    const read = await connection.value.request("thread/read", { threadId, includeTurns: true });
    const first = read.ok && firstTurn(read.value, delivery);
    if (!first) return;
    const list = await connection.value.request("thread/turns/list", { threadId, sortDirection: "desc", limit: 1 });
    if (!list.ok || !isRecord(list.value) || list.value.nextCursor !== null || !Array.isArray(list.value.data)
      || list.value.data.length !== 1 || list.value.data[0]?.id !== first.turn || list.value.data[0]?.status !== "inProgress"
      || !await ready(receiver) || !verify().ok) return;
    if (attempt.first ? !isDeepStrictEqual(attempt.first, first) : !advancePrep(attempt, { first }, runner)) return;
    if (verify().ok) return { kind: "delivered", threadId, ...first } as const;
  } finally { connection.value.close(); }
}
