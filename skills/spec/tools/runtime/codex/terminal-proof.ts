import { matchesMessage } from "./interactive-message";
export { matchesMessage };
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { InteractiveRequest, InteractiveTarget } from "../../launch/interactive";
import { currentCheckout } from "../../launch/managed";
import { inspectLaunchInstallation } from "../../launch/managed-terminal";
import { validRoot, type InteractiveRoot } from "../../launch/managed-terminal-state";
import { terminalWord } from "../../launch/request";
import { reconcileInteractiveLaunch } from "../../launch/terminal-reconcile";
import { launchTitle } from "../../launch/title";
import type { ManagedTarget } from "../../trees/managed-state";
import { sameSession, sameSource } from "../identity";
import type { CodexSource } from "../sessions";
import { codexSession, nativeRoot } from "./decode";
import { readCodexInstallation } from "./installation";
import { launchCodexInteractive } from "./interactive-port";
import { writerSelectionReader, type WriterSelectionPort } from "./writer-selection";

type Launch = Parameters<typeof launchCodexInteractive>;
type Delivery = { target: InteractiveTarget; root: InteractiveRoot; params: Record<string, unknown>; endpoint: string };
type ReadRequest =
  | { method: "thread/read"; threadId: string; includeTurns: false }
  | { method: "thread/turns/list"; threadId: string; sortDirection: "desc"; limit: 2 }
  | { method: "thread/items/list"; threadId: string; turnId: string; sortDirection: "asc"; limit: 1 }
  | { method: "plugin/installed" | "skills/list"; cwds: [string]; forceReload?: true };

export interface TerminalProofReads {
  readonly source: CodexSource;
  readonly endpoint: string;
  request(input: ReadRequest, signal: AbortSignal): Promise<Result<unknown>>;
  read: WriterSelectionPort["read"];
}

const unknown = { ok: false, reason: "cannot confirm the interactive session. Preserve the pending launch. Do not relaunch." } as const;

function check(condition: unknown): asserts condition {
  if (!condition) throw Error(unknown.reason);
}

function token(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value.trim() === value;
}

async function observe(delivery: Delivery, reads: TerminalProofReads, signal: AbortSignal) {
  const { target, root, params, endpoint } = delivery;
  const { cwd, installation: { source, revision, skill, version, root: path } } = target;
  const { ref, firstTurn } = root;
  const threadId = ref.id;
  const bound = () => !signal.aborted && sameSource(source, reads.source) && endpoint === reads.endpoint;
  check(bound() && sameSource(source, LOCAL_CODEX) && validRoot(root, target) && params.threadId === threadId);
  check(Array.isArray(params.input) && params.input.length === 2 && isRecord(params.input[0])
    && params.input[0].type === "text" && typeof params.input[0].text === "string" && params.input[0].text.trim()
    && isDeepStrictEqual(params.input[1], { type: "skill", name: "spec", path: skill }));
  const request = async (input: ReadRequest) => {
    check(bound());
    const response = await reads.request(input, signal);
    check(bound() && response.ok && isRecord(response.value));
    return response.value;
  };
  async function activeRoot() {
    const read = await request({ method: "thread/read", threadId, includeTurns: false });
    const t = read.thread;
    check(isRecord(t) && nativeRoot(t) && t.ephemeral === false);
    const session = codexSession(read, threadId, LOCAL_CODEX, new Date().toISOString());
    check(session.ok && session.value.cwd === cwd && session.value.status === "busy" && !session.value.attention
      && session.value.name === launchTitle(target.spec, target.mode, target.phase));
    const page = await request({ method: "thread/turns/list", threadId, sortDirection: "desc", limit: 2 });
    check(page.nextCursor === null && Array.isArray(page.data) && page.data.length === 1
      && isRecord(page.data[0]) && page.data[0].id === firstTurn && page.data[0].status === "inProgress");
  }
  await activeRoot();
  const items = await request({ method: "thread/items/list", threadId, turnId: firstTurn, sortDirection: "asc", limit: 1 });
  check(Array.isArray(items.data) && items.data.length === 1 && (items.nextCursor === null || token(items.nextCursor)));
  const [row] = items.data;
  check(isRecord(row) && row.turnId === firstTurn && isRecord(row.item) && token(row.item.id)
    && row.item.type === "userMessage" && matchesMessage(row.item.content, params.input));
  const expected = { threadId, cwd, turnId: firstTurn, messageId: row.item.id, skill: params.input[1] };

  const installed = await readCodexInstallation({ cwd, source, revision, skillPath: skill }, {
    source: LOCAL_CODEX, request: async (method, args) => ({ ok: true, value: await request({ method, ...args }) }),
  }, signal);
  check(bound() && installed.ok && installed.value.root === path && installed.value.version === version);
  const readSelection = writerSelectionReader({ revision, async read(...args) {
    const result = structuredClone(await reads.read(...args));
    check(result.ok && bound());
    const receipt = result.value.sessions.find(s => sameSession(s.ref, ref))?.receipts[0];
    check(receipt?.kind === "codex-skill" && isDeepStrictEqual(receipt.assetsAtLoad, { root: path, revision, version }));
    if ("observed" in receipt) check(isDeepStrictEqual(receipt.observed, expected));
    else check(isDeepStrictEqual(receipt.params, params) && isRecord(receipt.result)
      && (!("threadId" in receipt.result) || receipt.result.threadId === threadId));
    return result;
  } });
  const selected = await readSelection(cwd, source, signal);
  check(selected.ok);
  const session = selected.value.sessions.find(s => sameSession(s.ref, ref));
  check(session?.loaded !== "not-participating");
  const load = session?.loaded[0];
  check(session?.cwd === cwd && load?.selectionId === firstTurn && load.path === skill);
  await activeRoot();
  check(bound());
  return { ok: true, value: true } as const;
}

export async function verifyTerminalDelivery(sent: Delivery, reads: TerminalProofReads, cancel?: AbortSignal): Promise<Result<true>> {
  if (cancel?.aborted) return unknown;
  const timeout = AbortSignal.timeout(10_000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  const expired = Promise.withResolvers<typeof unknown>();
  const abort = () => expired.resolve(unknown);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([observe(structuredClone(sent), reads, signal), expired.promise]);
  } catch { return unknown; }
  finally { signal.removeEventListener("abort", abort); }
}

export { currentCheckout };

export function terminalConfirmation(projectDir: string, deps: Launch[3], native: NonNullable<Launch[4]>) {
  const { endpoint, workspace, cancel } = deps;
  const { own, sources, installation } = structuredClone({ own: workspace.own, sources: workspace.sources, installation: deps.installation });
  const { runner } = workspace;
  return (id: string, delivery: Delivery, current: () => boolean = () => true) => {
    const { target } = delivery;
    return (reads: TerminalProofReads) => reconcileInteractiveLaunch(projectDir, { id, target }, {
      terminal: {
        get source() { return reads.source; },
        async read(key) {
          if (!current() || key !== id || !(await verifyTerminalDelivery(delivery, reads, cancel)).ok) return unknown;
          return { ok: true, value: [{ id, target, root: delivery.root, kind: "fresh-root", state: "live" }] };
        },
      },
      workspace: {
        own, sources, runner,
        verifyWriter(verify) {
          if (!current() || !workspace.verifyWriter(verify).ok || cancel?.aborted || native.env.CODEX_HOME
            || deps.endpoint !== endpoint || reads.endpoint !== endpoint || deps.workspace !== workspace || workspace.runner !== runner
            || !isDeepStrictEqual(own, workspace.own) || !isDeepStrictEqual(sources, workspace.sources)
            || !isDeepStrictEqual(installation, deps.installation)) return unknown;
          const installed = inspectLaunchInstallation(installation);
          return installed.ok && isDeepStrictEqual(installed.value, target.installation)
            && currentCheckout(projectDir, target, runner) ? verify() : unknown;
        },
        async refreshSessions() {
          const live = await workspace.refreshSessions();
          if (!live.ok) return live;
          const session = live.value.snapshot.sessions.find(s => sameSession(s.ref, delivery.root.ref));
          if (session?.status !== "busy" || session.attention || session.cwd !== target.cwd
            || (session.name !== undefined && session.name !== launchTitle(target.spec, target.mode, target.phase))) return unknown;
          return (await verifyTerminalDelivery(delivery, reads, cancel)).ok ? live : unknown;
        },
      },
    });
  };
}

export async function deliverCodexTerminal(
  projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: Launch[3], native: NonNullable<Launch[4]>,
) {
  const { endpoint } = deps;
  const verify = terminalConfirmation(projectDir, deps, native);
  let sent: Pick<Delivery, "root" | "params"> | undefined;
  const reply = await launchCodexInteractive(projectDir, request, assignment, deps, {
    ...native, async connect(path) {
      const connected = await native.connect(path);
      if (!connected.ok) return connected;
      const rpc = connected.value;
      return { ok: true, value: {
        close: () => rpc.close(),
        async request(method, args) {
          if (method !== "turn/start") return rpc.request(method, args);
          const params = structuredClone(args);
          const result = await rpc.request(method, args);
          const turn = result.ok && isRecord(result.value) && result.value.turn;
          if (token(params.threadId) && isRecord(turn) && token(turn.id)) {
            sent = { params, root: { ref: { source: { ...LOCAL_CODEX }, id: params.threadId }, firstTurn: turn.id } };
          }
          return result;
        },
      } };
    },
  });
  if (!reply.ok) return reply;
  if (!sent) return { ...unknown, kind: "outcome-unknown" as const, id: reply.value.id, target: reply.value.target };
  const { id, target } = structuredClone(reply.value);
  const delivery = { target, endpoint, ...sent };
  const confirm = verify(id, delivery);
  return { ok: true as const, value: { ...reply.value, confirm } };
}
