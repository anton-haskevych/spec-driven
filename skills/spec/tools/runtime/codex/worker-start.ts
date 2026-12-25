import { crewId } from "../identity";
import { sendThrough } from "../gated-send";
import { LOCAL_CODEX } from "../sessions";
import type { SendGate, StartIdentity, StartLookup, StartOutcome, StartRequest } from "../worker-host";
import type { ProbeRpc } from "./probe-rpc";
import { acknowledgeTask, assignmentDigest, checkEmptyRoot, createWorkerRoot, issueTask, launchWindow, nameWorker, recoverTask, verifyUnsentRoot, type NativeStart, type WorkerInput } from "./worker-start-native";
import { reader } from "./worker-status";

const windowOn = (rpc: ProbeRpc, cwd: string, scoped: boolean) => launchWindow({ source: LOCAL_CODEX, request: reader(rpc) }, LOCAL_CODEX, cwd, scoped);

type Prepare = (threadId: string) => Promise<void>;

async function makeRoot(native: NativeStart, title: string, prepare?: Prepare) {
  const session = await createWorkerRoot(native);
  const { id } = session;
  await checkEmptyRoot(native, id);
  await nameWorker(native, id, title);
  await prepare?.(id);
  await checkEmptyRoot(native, id, title);
  return session;
}

// A named thread without a turn, for another server to start.
export async function makeThread(rpc: ProbeRpc, { cwd, title }: Pick<StartRequest, "cwd" | "title">, prepare: Prepare): Promise<string> {
  const window = windowOn(rpc, cwd, true);
  try { return (await makeRoot(window.native, title, prepare)).id; } finally { window.close(); }
}

// The turn that our first message started, and undefined as long as nobody can see it.
export async function turnOf(rpc: ProbeRpc, { title, cwd, thread }: StartIdentity): Promise<string | undefined> {
  if (!thread) return undefined;
  const window = windowOn(rpc, cwd, false);
  try { return await recoverTask(window.native, thread.id, title, thread.digest); } catch { return undefined; } finally { window.close(); }
}

// The thread is created and named first. An empty thread is no work, so everything before the gate is "not started".
export async function startThread(rpc: ProbeRpc, request: StartRequest, gate: SendGate<StartIdentity>, prepare?: Prepare): Promise<StartOutcome> {
  const { cwd, title, prompt, skill } = request;
  if (!skill) return { kind: "not-started", reason: "a Codex worker needs the skill file it opens first" };
  const window = windowOn(rpc, cwd, true);
  const { native } = window;
  // What stood in the way of preparing it is worth more than the step it happened at.
  let unprepared: string | undefined;
  const prepared: Prepare | undefined = prepare && (async (id) => { try { await prepare(id); } catch (error) { unprepared = error instanceof Error ? error.message : String(error); throw error; } });
  try {
    const session = await makeRoot(native, title, prepared);
    const { id } = session;
    const input: WorkerInput = [{ type: "text", text: prompt }, { type: "skill", name: "spec", path: skill }];
    const digest = assignmentDigest(input);
    const sent = await sendThrough(gate, { title, cwd, thread: { id, digest } }, () => {
      native.signal.throwIfAborted();
      return issueTask(native, id, input);
    });
    if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
    try {
      const firstTurn = await acknowledgeTask(native, id, title, digest, sent.reply).catch(() => recoverTask(native, id, title, digest));
      return { kind: "started", worker: { id: crewId(session), sessionId: id, firstTurn } };
    } catch { return { kind: "uncertain", reason: window.held().reason }; }
  } catch { return { kind: "not-started", reason: unprepared ?? window.held().reason }; }
  finally { window.close(); }
}

// Even then an empty thread is no proof on its own: the server may still run a request whose sender died.
export async function findThread(rpc: ProbeRpc, { title, cwd, thread }: StartIdentity, launcherExited: boolean): Promise<StartLookup> {
  if (!thread) return { kind: "unknown", reason: "Codex never named its thread" };
  const { id, digest } = thread;
  const window = windowOn(rpc, cwd, false);
  try {
    const firstTurn = await recoverTask(window.native, id, title, digest).catch(() => undefined);
    if (firstTurn) return { kind: "found", worker: { id: crewId({ id, source: LOCAL_CODEX }), sessionId: id, firstTurn } };
    if (!launcherExited) return { kind: "unknown", reason: "its launcher may still be starting it" };
    return await verifyUnsentRoot(window.native, id, title) ? { kind: "absent" } : { kind: "unknown", reason: "its thread holds something else" };
  } catch { return { kind: "unknown", reason: "its thread could not be read" }; }
  finally { window.close(); }
}
