import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import type { Holder } from "../../claims/remote-payload";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { sameSession, sameSource, sourceKey } from "../identity";
import type { SessionRef } from "../sessions";
import { managedReaders, type NativeWorkspace } from "./managed";
import { runOwnershipEntry, type OwnershipEntryRequest } from "./ownership-entry";
import { refreshProject, unchangedClaims, writerPin } from "./paired-operations-scope";
import { runWorkspaceEntry, type WorkspaceEntryRequest } from "./workspace-entry";
import { discoverWriterPair, type WriterPair, type WriterPairPort, type WriterProjectEvidence, type WriterSourceEvidence } from "./writer-pair";
import { managedWriterPort } from "./writer-project";

type Operation = OwnershipEntryRequest["operation"] | WorkspaceEntryRequest["operation"];
type Request<T extends Operation> = Pick<OwnershipEntryRequest, "cwd" | "runtime" | "revision"> & {
  expectedOwn: SessionRef;
  operation: T;
};
type Native = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];

export interface PairedOperationsPort {
  readHost: WriterPairPort["readHost"];
  authorize?(scope: WriterPair & { holder: Holder; common: string; operation: Operation }): Promise<Result<true>>;
}

const CHANGED = { ok: false, reason: "writer selection or initiating session changed, reconcile before continuing" } as const;
const INVALID = { ok: false, reason: "provide a valid operation and explicit authority for this caller and target" } as const;

type Pin = NonNullable<ReturnType<typeof writerPin>>;

function pinnedReaders(pair: WriterPair, native: Native, hosts: ReadonlyMap<string, WriterSourceEvidence>,
  port: PairedOperationsPort, project: WriterProjectEvidence, expected: Pin, operation: Operation): typeof managedReaders {
  let board: RuntimeBoardInputs | undefined;
  async function readHosts() {
    const signal = AbortSignal.timeout(10_000);
    const timeout = Promise.withResolvers<undefined>();
    signal.addEventListener("abort", () => timeout.resolve(undefined), { once: true });
    const reads = [...hosts.values()].map(async host => {
      const fresh = await port.readHost(pair.cwd, { ...host.source }, signal);
      if (fresh.ok && !signal.aborted && sameSource(host.source, fresh.value.source)) return structuredClone(fresh.value);
    });
    return Promise.race([Promise.all(reads).then(rows => rows.filter(row => row !== undefined)), timeout.promise]);
  }
  async function refresh<T extends NativeWorkspace>(read: () => Promise<Result<T>>): Promise<Result<T>> {
    const fresh = await readHosts();
    if (fresh?.length !== hosts.size) return CHANGED;
    const locked = board && (operation.action === "take" || operation.action === "release" || operation.action === "takeover")
      ? operation : undefined;
    const result = await read();
    if (!result.ok) return result;
    const current = refreshProject(native.common, project, result.value, board, locked);
    if (!current || !sameSession(pair.own, native.own)
      || !isDeepStrictEqual(expected, writerPin(pair.own, current, fresh, result.value))) return CHANGED;
    return result;
  }
  return async (cwd, runtime) => {
    if (cwd !== pair.cwd || runtime !== pair.runtime) return CHANGED;
    const initial = await refresh(native.refreshWorkspace);
    if (!initial.ok) return initial;
    return { ok: true, value: {
      ...native, initial: initial.value.snapshot, initialClaudeProcesses: initial.value.claudeProcesses,
      read: () => refresh(async () => {
        const result = await native.read();
        if (result.ok) board = result.value;
        return result;
      }),
      refreshWorkspace: () => refresh(native.refreshWorkspace),
      async refreshSessions() {
        const fresh = await refresh(native.refreshWorkspace);
        return fresh.ok ? { ok: true, value: fresh.value.snapshot } : fresh;
      },
    } };
  };
}

async function bind(request: Request<Operation>, port: PairedOperationsPort) {
  const { cwd, runtime, revision, expectedOwn, operation } = request;
  const { action } = operation;
  const protectedAction = action === "activate" || action === "rollback" || action === "takeover" || action === "prune";
  if (protectedAction && !port.authorize) return INVALID;
  if (!expectedOwn?.id || expectedOwn.source?.runtime !== runtime || !revision) return INVALID;
  const native = await managedReaders(cwd, runtime);
  if (!native.ok) return native;
  if (!sameSession(expectedOwn, native.value.own)) return CHANGED;
  const hosts = new Map<string, WriterSourceEvidence>();
  const readers = native.value;
  let processes = readers.initialClaudeProcesses;
  let expected: Pin | undefined;
  let project: WriterProjectEvidence | undefined;
  const discovery = managedWriterPort(async (dir, source, signal) => {
    const observed = await port.readHost(dir, source, signal);
    if (observed.ok) hosts.set(sourceKey(source), structuredClone(observed.value));
    return observed;
  }, { runner: systemRunner, async sessions() {
    return { ok: true, value: {
      ...readers,
      get initialClaudeProcesses() { return processes; },
      async refreshSessions() {
        const fresh = await readers.refreshWorkspace();
        if (!fresh.ok) return fresh;
        processes = fresh.value.claudeProcesses;
        return { ok: true, value: fresh.value.snapshot };
      },
    } };
  } });
  const result = await discoverWriterPair(cwd, runtime, {
    ...discovery,
    async readProject(dir, own, snapshot, signal) {
      const observed = await discovery.readProject(dir, own, snapshot, signal);
      if (!observed.ok) return observed;
      if (project && !unchangedClaims(project, observed.value)) return CHANGED;
      project = observed.value;
      const pin = writerPin(own, project, [...hosts.values()], { snapshot, claudeProcesses: processes });
      if (!pin || (expected && !isDeepStrictEqual(expected, pin))) return CHANGED;
      expected = pin;
      return observed;
    },
  });
  if (!result.ok) return result;
  const pair = result.value;
  if (!project || !expected || hosts.size !== 2 || revision !== pair.revision || !sameSession(expectedOwn, pair.own)) return CHANGED;
  if (protectedAction) {
    const { common, holder } = native.value;
    const approval = await port.authorize?.(structuredClone({ ...pair, common, holder, operation }));
    if (approval?.ok !== true || approval.value !== true) return INVALID;
  }
  return { ok: true, pair, readers: pinnedReaders(pair, readers, hosts, port, project, expected, operation) } as const;
}

export async function runPairedOwnership(input: Request<OwnershipEntryRequest["operation"]>, port: PairedOperationsPort):
  ReturnType<typeof runOwnershipEntry> {
  try {
    const request = structuredClone(input);
    const { operation } = request;
    if (operation.action === "activate") {
      if (operation.restarted !== true) return INVALID;
    } else if (!operation.generation || !["rollback", "preview", "take", "takeover", "release"].includes(operation.action)) {
      return INVALID;
    }
    if ((operation.action === "takeover" || operation.action === "release") && !operation.expected) return INVALID;
    if (operation.action === "preview" && operation.for !== "takeover" && operation.for !== "release") return INVALID;
    const bound = await bind(request, port);
    if (!bound.ok) return bound;
    return await runOwnershipEntry({ ...bound.pair, operation }, bound.readers);
  } catch { return CHANGED; }
}

export async function runPairedWorkspace(input: Request<WorkspaceEntryRequest["operation"]>, port: PairedOperationsPort):
  ReturnType<typeof runWorkspaceEntry> {
  try {
    const request = structuredClone(input);
    const { operation } = request;
    if (!operation.generation || !["create", "reuse", "prune"].includes(operation.action)) return INVALID;
    if (operation.action === "prune" && !operation.evidence?.trim()) return INVALID;
    const bound = await bind(request, port);
    if (!bound.ok) return bound;
    return await runWorkspaceEntry({ ...bound.pair, operation }, bound.readers);
  } catch { return CHANGED; }
}
