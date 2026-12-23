import { sendThrough } from "../gated-send";
import { crewId } from "../crew-host";
import { LOCAL_CODEX } from "../sessions";
import type { SendGate, StartIdentity, StartLookup, StartOutcome, StartRequest } from "../worker-host";
import type { ProbeRpc } from "./probe-rpc";
import { acknowledgeTask, assignmentDigest, checkEmptyRoot, createWorkerRoot, issueTask, launchWindow, nameWorker, recoverTask, verifyUnsentRoot, type WorkerInput } from "./worker-start-native";
import { reader } from "./worker-status";

const windowOn = (rpc: ProbeRpc, cwd: string, scoped: boolean) => launchWindow({ source: LOCAL_CODEX, request: reader(rpc) }, LOCAL_CODEX, cwd, scoped);

// The thread is created and named first. An empty thread is no work, so everything before the gate is "not started".
export async function startThread(rpc: ProbeRpc, request: StartRequest, gate: SendGate<StartIdentity>): Promise<StartOutcome> {
  const { cwd, title, prompt, skill } = request;
  if (!skill) return { kind: "not-started", reason: "a Codex worker needs the skill file it opens first" };
  const window = windowOn(rpc, cwd, true);
  const { native } = window;
  try {
    const session = await createWorkerRoot(native, []);
    const { id } = session;
    await checkEmptyRoot(native, id);
    await nameWorker(native, id, title);
    await checkEmptyRoot(native, id, title);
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
  } catch { return { kind: "not-started", reason: window.held().reason }; }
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
