import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { interactiveRequest, type InteractiveRequest } from "../../launch/interactive";
import { launchInteractive } from "../../launch/interactive-adapter";
import { checkoutPath, terminalWord } from "../../launch/request";
import type { ManagedTarget } from "../../trees/managed-state";
import { sameSource } from "../identity";
import type { SessionRef } from "../sessions";
import { nativeRoot, codexSession, loadedPage, PAGE_SIZE } from "./decode";
import type { CodexInteractiveLauncher } from "./interactive-terminal";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import type { ProbeRpc } from "./probe-rpc";

export interface InteractiveNative {
  env: Env;
  runner: AsyncRunner;
  connect: typeof connectPickup;
}

interface Binding {
  endpoint: string;
  own: SessionRef;
  cancel?: AbortSignal;
  acceptRoot?(id: string, loaded: ReadonlySet<string>): boolean;
  beforeStart?(): Promise<boolean>;
  acknowledged?(turn: string): boolean;
  contradictoryReply?(): void;
  bindRoot?(ref: SessionRef): Promise<boolean>;
}

type Port = CodexInteractiveLauncher & { close(): void };
type Dependencies = Omit<Parameters<typeof launchInteractive>[3], "host"> & Pick<Binding, "endpoint" | "cancel">;
const unavailable = { ok: false, reason: "cannot verify the configured Codex launch endpoint" } as const;
const unknown = { ok: false, reason: "cannot verify the interactive Codex request. Preserve the pending launch." } as const;

function token(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value === value.trim();
}

async function loadedIds(rpc: ProbeRpc, current: () => boolean) {
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let n = 0; n < 20 && current(); n++) {
    const reply = await rpc.request("thread/loaded/list", { limit: PAGE_SIZE, ...(cursor && { cursor }) });
    if (!reply.ok) return;
    const page = loadedPage(reply.value);
    if (!page.ok) return;
    for (const id of page.value.ids) {
      if (ids.has(id)) return;
      ids.add(id);
    }
    cursor = page.value.next;
    if (!cursor) return ids;
    if (cursors.has(cursor)) return;
    cursors.add(cursor);
  }
}

export function freshRoot(reply: unknown, cwd: string) {
  const thread = isRecord(reply) ? reply.thread : undefined;
  if (!isRecord(thread) || !token(thread.id) || !nativeRoot(thread) || thread.ephemeral !== false
    || !Array.isArray(thread.turns) || thread.turns.length !== 0) return;
  const decoded = codexSession(reply, thread.id, LOCAL_CODEX, new Date().toISOString());
  if (decoded.ok && decoded.value.cwd === cwd && decoded.value.status === "idle") return decoded.value;
}

export async function connectInteractivePort(
  binding: Binding,
  native: InteractiveNative = { env: process.env, runner: systemAsyncRunner, connect: connectPickup },
): Promise<Result<Port>> {
  const { endpoint, cancel } = binding;
  const available = () => !cancel?.aborted && !native.env.CODEX_HOME;
  if (!available()) return unavailable;
  const daemon = await localDaemon(native.runner);
  if (!daemon.ok || daemon.value.socketPath !== endpoint || !available()) return unavailable;
  const connected = await native.connect(endpoint);
  if (!connected.ok) return unavailable;
  if (!available()) {
    connected.value.close();
    return unavailable;
  }
  return interactivePort(binding, connected.value, available);
}

export function interactivePort(binding: Binding, rpc: ProbeRpc, available: () => boolean): Result<Port> {
  const { own, cancel, beforeStart, bindRoot } = binding;
  const initiator = sameSource(own.source, LOCAL_CODEX) ? own.id : undefined;
  let closed = false;
  let attempted = false;
  const close = () => {
    if (closed) return;
    closed = true;
    rpc.close();
  };
  return { ok: true, value: {
    source: { ...LOCAL_CODEX }, cancel, close,
    async launch({ id, start: { cwd }, name }, verify, signal) {
      const current = () => !closed && available() && !signal.aborted && verify().ok;
      if (attempted || !token(id) || !checkoutPath(cwd) || !token(name) || !current()) return unknown;
      attempted = true;
      const loaded = await loadedIds(rpc, current);
      if (!loaded || (initiator !== undefined && !loaded.has(initiator)) || !current()) return unknown;
      if (beforeStart && (!await beforeStart() || !current())) return unknown;
      const started = await rpc.request("thread/start", { cwd });
      if (!started.ok || !isRecord(started.value) || started.value.cwd !== cwd) return unknown;
      const root = freshRoot(started.value, cwd);
      if (!root || loaded.has(root.ref.id) || (binding.acceptRoot && !binding.acceptRoot(root.ref.id, loaded)) || !current()) return unknown;
      const threadId = root.ref.id;
      const named = await rpc.request("thread/name/set", { threadId, name });
      if (!named.ok || !isRecord(named.value) || !current()) return unknown;
      const read = await rpc.request("thread/read", { threadId, includeTurns: !!bindRoot });
      const observed = read.ok && freshRoot(read.value, cwd);
      if (!observed || observed.ref.id !== threadId || observed.name !== name || !current()) return unknown;
      if (bindRoot && (!await bindRoot(observed.ref) || !current())) return unknown;
      return openedThread(rpc, { id, threadId, cwd, binding }, current, signal);
    },
  } };
}

function openedThread(rpc: ProbeRpc, target: { id: string; threadId: string; cwd: string; binding: Binding }, current: () => boolean,
  signal: AbortSignal): Awaited<ReturnType<Port["launch"]>> {
  const { id, threadId, cwd } = target;
  let sent = false;
  return { ok: true, value: {
    id, source: { ...LOCAL_CODEX }, observedCwd: cwd,
    async send(input, held, active) {
      if (sent || signal !== active || !current() || !held().ok) return unknown;
      sent = true;
      const [message, skill] = input;
      if (input.length !== 2 || message.type !== "text" || !message.text.trim()
        || skill.type !== "skill" || skill.name !== "spec" || !checkoutPath(skill.path)) return unknown;
      const reply = await rpc.request("turn/start", { threadId, input: [
        { type: "text", text: message.text }, { type: "skill", name: "spec", path: skill.path },
      ] });
      if (!reply.ok) return unknown;
      const turn = isRecord(reply.value) && reply.value.turn;
      if (!isRecord(reply.value) || ("threadId" in reply.value && reply.value.threadId !== threadId)
        || !isRecord(turn) || !token(turn.id) || turn.status !== "inProgress") {
        target.binding.contradictoryReply?.();
        return unknown;
      }
      return current() && held().ok && (!target.binding.acknowledged || target.binding.acknowledged(turn.id))
        ? { ok: true, value: true } : unknown;
    },
  } };
}

export async function launchCodexInteractive(
  projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: Dependencies, native?: InteractiveNative,
) {
  const { workspace, installation, endpoint, cancel } = deps;
  if (!sameSource(request.source, LOCAL_CODEX) || !sameSource(installation.source, LOCAL_CODEX)) return unavailable;
  const pinned = structuredClone({ request, assignment });
  const parsed = interactiveRequest(pinned.request);
  if (!parsed.ok) return parsed;
  const port = await connectInteractivePort({ endpoint, own: workspace.own, cancel }, native);
  if (!port.ok) return port;
  try {
    return await launchInteractive(projectDir, pinned.request, pinned.assignment, { workspace, installation, host: port.value });
  } finally { port.value.close(); }
}
