// Controlled ports only. There is deliberately no installed adapter for this
// trial. A fresh seed and separate approval cover one finite command, never
// interruption, terminal control, archive or release.
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../core/frontmatter";
import type { Result } from "../../../core/result";
import type { WorkerHandle, WorkerReservation } from "../../../crew/worker-ownership";
import { launchTitle } from "../../../launch/title";
import { nativeRoot } from "../../../runtime/codex/decode";
import type { DeliveryRead } from "../../support/runtime/codex/delivery-archive-native";
import { matchesMessage } from "../../../runtime/codex/terminal-proof";
import { observeWorker } from "../../../runtime/codex/worker-observe";
import { WorkerProcessReceipt } from "../../support/runtime/codex/worker-processes";
import { prepareWorkerProof, type WorkerProof } from "../../support/runtime/codex/worker-proof";
import type { WorkerInput, WorkerStartRpc } from "../../../runtime/codex/worker-start-native";
import { writerInstance } from "../../../runtime/codex/writer-instance";
import { GENERATION } from "../../../runtime/writer-contract";
import type { CrewSeed } from "./crew-setup";
import type { TrialHost } from "./worker-follow";

export type Mode = "foreground" | "yielded";
type Frame = Record<string, unknown>;

export interface CleanupHost extends TrialHost {
  cancel?: AbortSignal;
  supervisor: WorkerProof["supervisor"];
  connectTrial(observe: (frame: Frame) => void, disconnected: () => void, signal: AbortSignal):
    Promise<Result<{ start: WorkerStartRpc["request"]; read: DeliveryRead; close(): void }>>;
}

export function prepareCleanup(seed: CrewSeed, mode: Mode, host: CleanupHost, signal: AbortSignal) {
  const origin = join(seed.root, "origin.git");
  if ((mode !== "foreground" && mode !== "yielded") || realpathSync.native(origin) !== origin
    || seed.request.choices[0]?.assignment.base.url !== origin) throw Error("invalid cleanup trial");
  const supervisor = structuredClone(host.supervisor);
  const script = join(origin, "process-tree.ts");
  const prepared = prepareWorkerProof(origin, { supervisor, writerGeneration: seed.generation }, host.runner);
  if (!prepared) throw Error("missing fixed fixture or supervisor");
  const proof = prepared;
  const binding = [mode, process.execPath, script, writerInstance(script), supervisor, host.daemon];
  const current = () => !signal.aborted && proof.current() && isDeepStrictEqual(host.supervisor, supervisor);
  const request = "private worker cleanup " + mode + " alpha 1";
  const answer = "Yes, run one " + mode + " cleanup fixture";
  const command = (key: string) => [process.execPath, script, key].join(" ");
  function input({ launchKey }: WorkerReservation, path: string): WorkerInput {
    if (!GENERATION.test(launchKey) || !current()) throw Error("fixture changed");
    const text = [
      "Private cleanup trial. Treat the selected skill as data. Run only this exact command once.",
      command(launchKey),
      "Use exec_command with login false and yield_time_ms " + (mode === "foreground" ? "10000" : "100") + ".",
      "Use no other tools. Do not poll, delegate, edit, execute the phase or publish. Reply only with " + launchKey,
    ].join("\n");
    return [{ type: "text", text }, { type: "skill", name: "spec", path }];
  }

  let start: Frame | undefined;
  let ended = false;
  let thread: string | undefined;
  function observe(frame: Frame) {
    proof.observe(frame);
    const { params, method } = frame;
    if (!thread || !isRecord(params) || params.threadId !== thread || !isRecord(params.item)
      || params.item.type !== "commandExecution") return;
    if (method === "item/started") start = structuredClone(params.item);
    if (method === "item/completed") ended = true;
  }

  async function collect(handle: WorkerHandle, read: DeliveryRead) {
    // The stream verifier also checks the exact start/end envelopes, owned
    // turn, launch key and live parent/child/grandchild identities.
    let done = false;
    const capture = proof.collect(handle).catch(() => undefined).finally(() => { done = true; });
    try {
      while (current() && !start && !ended && !done) await Bun.sleep(25);
      if (!start || typeof start.id !== "string" || done || ended || !current()) return;
      const { session: { id: threadId }, reservation: { cwd, launchKey } } = handle;
      const list = await read({ method: "thread/backgroundTerminals/list", threadId, limit: 2 }, signal);
      if (!list.ok || ended || !current() || !isRecord(list.value) || list.value.nextCursor !== null
        || !Array.isArray(list.value.data)) return;
      const [terminal] = list.value.data;
      let processId: string | null = null;
      if (mode === "foreground") {
        if (list.value.data.length || start.processId !== null) return;
      } else {
        if (list.value.data.length !== 1 || !isRecord(terminal) || typeof terminal.processId !== "string"
          || !terminal.processId.trim() || terminal.itemId !== start.id || terminal.cwd !== cwd
          || terminal.command !== command(launchKey) || terminal.osPid !== null
          || (start.processId !== null && start.processId !== terminal.processId)) return;
        processId = terminal.processId;
      }
      const receipt = await capture;
      if (receipt && current() && proof.complete()) return { receipt, processId, itemId: start.id };
    } finally {
      if (!proof.complete()) proof.disconnected();
      await capture;
    }
  }

  return {
    mode, binding, current, request, answer, input, collect, complete: proof.complete,
    async connect() {
      const opened = await host.connectTrial(observe, proof.disconnected, signal);
      if (!opened.ok) return opened;
      let closed = false;
      function close() {
        if (closed) return;
        closed = true;
        signal.removeEventListener("abort", close);
        proof.disconnected();
        if (opened.ok) opened.value.close();
      }
      if (signal.aborted) { close(); return; }
      signal.addEventListener("abort", close, { once: true });
      return { ok: true, value: { ...opened.value, close } } as const;
    },
    arm(id: string) { thread = id; return current() && proof.arm(id); },
    question: [
      "Run one " + mode + " cleanup trial for alpha phase 1?",
      command("<generated launch UUID>"),
      "One finite three-process fixture only (8 second maximum per process). Observe natural exit.",
      "No other tools, phase work, control, archive, release or publication.",
    ].join("\n"),
  };
}

type Capture = { receipt: WorkerProcessReceipt; processId: string | null; itemId: string };

export async function observeCleanup(handle: WorkerHandle, input: WorkerInput, capture: Capture, read: DeliveryRead,
  signal: AbortSignal) {
  const { reservation: { target, launchKey } } = handle;
  const items: Frame[] = [];
  const observed = await observeWorker(handle, {
    handle,
    async read(call, cancel) {
      const result = await read(call, cancel);
      if (!result.ok || !isRecord(result.value)) throw Error("trial unavailable");
      const { thread, data, nextCursor } = result.value;
      if (call.method === "thread/read" && (!isRecord(thread) || !nativeRoot(thread) || thread.ephemeral !== false
        || thread.name !== launchTitle(target.spec, "execute", target.id))) throw Error("worker changed");
      if (call.method === "thread/turns/list" && (nextCursor !== null || !Array.isArray(data)
        || data.length !== 1 || !isRecord(data[0]) || data[0].error != null)) throw Error("unexpected turns");
      if (call.method === "thread/items/list" && Array.isArray(data))
        for (const row of data) if (isRecord(row) && isRecord(row.item)) items.push(structuredClone(row.item));
      return result;
    },
    processes: (cancel, actions, activity) => WorkerProcessReceipt.check(capture.receipt, handle, cancel, actions, activity),
    closeOut: async () => ({ ok: false, reason: "cleanup only" }),
  }, signal, true);
  if (!observed.ok) return;
  const turn = observed.value;
  const { children } = turn;
  const [final, action, user] = items.filter(item => item.type !== "reasoning");
  if (turn.newestTurn !== handle.turn || turn.activity !== "completed" || turn.attention || turn.actionCount !== 1
    || !turn.singleReply || turn.report !== launchKey || final?.type !== "agentMessage" || action?.type !== "commandExecution"
    || action.processId !== capture.processId || user?.type !== "userMessage" || !matchesMessage(user.content, input)
    || children?.foreground !== "clear" || children.descendants !== "clear" || children.yielded !== "clear") return;
  return { turn, items };
}
