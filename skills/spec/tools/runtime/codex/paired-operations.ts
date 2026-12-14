import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import type { Holder } from "../../claims/remote-payload";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { sameSession } from "../identity";
import type { SessionRef } from "../sessions";
import { managedReaders, type NativeWorkspace } from "./managed";
import { runOwnershipEntry, type OwnershipEntryRequest } from "./ownership-entry";
import { leasedProject, leasedWriterHosts, unchangedClaims, writerPin } from "./paired-operations-scope";
import { runWorkspaceEntry, type WorkspaceEntryRequest } from "./workspace-entry";
import { discoverWriterPair, type WriterPair, type WriterPairPort, type WriterProjectEvidence } from "./writer-pair";
import { initialWriterProject, managedWriterPort, nativeScope } from "./writer-project";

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

function pinnedReaders(pair: WriterPair, native: Native, port: PairedOperationsPort,
  binding: { project: WriterProjectEvidence; expected: Pin; operation: Operation; runner: Runner }): typeof managedReaders {
  const { operation, project, expected, runner } = binding;
  const { cwd, own } = pair;
  let board: RuntimeBoardInputs | undefined;
  async function refresh<T extends NativeWorkspace>(read: () => Promise<Result<T>>): Promise<Result<T>> {
    const locked = board && (operation.action === "take" || operation.action === "release" || operation.action === "takeover")
      ? operation : undefined;
    const result = await read();
    if (!result.ok) return result;
    if (!sameSession(own, native.own)) return CHANGED;
    const context = { cwd, own, snapshot: result.value.snapshot };
    const round = await leasedWriterHosts(port.readHost, context,
      () => leasedProject(native.common, project, result.value, { board, locked, runner }));
    if (!round || !sameSession(own, native.own)) return CHANGED;
    const latest = await native.refreshWorkspace();
    if (!latest.ok || !sameSession(own, native.own)) return CHANGED;
    const workspace = latest.value;
    const staged = "prepareHost" in port.readHost;
    if (staged && !isDeepStrictEqual(nativeScope(result.value.snapshot), nativeScope(workspace.snapshot))) return CHANGED;
    const final = leasedProject(native.common, project, workspace, { board, locked, runner });
    if (!final || !isDeepStrictEqual(expected, writerPin(own, final, round.hosts, workspace))) return CHANGED;
    return { ok: true, value: { ...result.value, ...workspace } };
  }
  return async (cwd, runtime) => {
    if (cwd !== pair.cwd || runtime !== pair.runtime) return CHANGED;
    const initial = await refresh(native.refreshWorkspace);
    if (!initial.ok) return initial;
    return { ok: true, value: {
      ...native, initial: initial.value.snapshot, initialStartDirs: initial.value.startDirs,
      initialClaudeProcesses: initial.value.claudeProcesses,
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
  const bound = await bindWriterOperation(request, port, native.value);
  if (!bound.ok) return bound;
  const { pair } = bound;
  if (protectedAction) {
    const { common, holder } = native.value;
    const approval = await port.authorize?.(structuredClone({ ...pair, common, holder, operation }));
    if (approval?.ok !== true || approval.value !== true) return INVALID;
  }
  return bound;
}

export async function bindWriterOperation(request: Request<Operation>, port: PairedOperationsPort, readers: Native, runner: Runner = systemRunner) {
  const { cwd, runtime, expectedOwn, revision, operation } = request;
  if (!sameSession(expectedOwn, readers.own)) return CHANGED;
  let processes = readers.initialClaudeProcesses;
  let expected: Pin | undefined;
  let project: WriterProjectEvidence | undefined;
  const atomic = !("prepareHost" in port.readHost);
  if (atomic && !(await initialWriterProject(cwd, readers, runner)).ok) return CHANGED;
  const discovery = managedWriterPort(port.readHost, { runner, async sessions() {
    return { ok: true, value: {
      ...readers,
      get initialClaudeProcesses() { return processes; },
      async refreshSessions() {
        const fresh = await readers.refreshWorkspace();
        if (!fresh.ok) return fresh;
        processes = fresh.value.claudeProcesses;
        if (atomic && !(await initialWriterProject(cwd, { ...readers, initial: fresh.value.snapshot,
          initialClaudeProcesses: processes }, runner)).ok) return CHANGED;
        return { ok: true, value: fresh.value.snapshot };
      },
    } };
  } });
  const result = await discoverWriterPair(cwd, runtime, {
    ...discovery,
    async readProject(...args) {
      const observed = await discovery.readProject(...args);
      if (!observed.ok || (project && !unchangedClaims(project, observed.value))) return CHANGED;
      project = observed.value;
      return observed;
    },
    completed(current, observed, snapshot) {
      const pin = writerPin(expectedOwn, current, observed, { snapshot, claudeProcesses: processes });
      if (!pin || (expected && !isDeepStrictEqual(expected, pin))) return false;
      expected = pin;
      return true;
    },
  });
  if (!result.ok) return result;
  const pair = result.value;
  if (!project || !expected || revision !== pair.revision || !sameSession(expectedOwn, pair.own)) return CHANGED;
  return { ok: true, pair, readers: pinnedReaders(pair, readers, port, { project, expected, operation, runner }) } as const;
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
