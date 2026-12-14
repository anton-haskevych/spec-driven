import { isDeepStrictEqual } from "node:util";
import type { Git } from "../../core/git";
import type { managedReaders, NativeWorkspace } from "../codex/managed";
import { directories, nativeScope, readWriterInventory, type WriterInventory } from "../codex/writer-project";
import { sameSession, sessionKey } from "../identity";
import type { ClaudeEntryReceipt } from "./active-capture";
import { currentClaudeWriter } from "./paired-entry";

type Readers = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];

// Only the active caller has loading evidence. A second participant in either
// observation must refuse, even if it leaves before the other observation.
export function planScope(caller: ClaudeEntryReceipt, inventory: WriterInventory, workspace: NativeWorkspace) {
  const { snapshot, startDirs, claudeProcesses } = workspace;
  const key = sessionKey(caller.ref);
  const own = snapshot.sessions.find(row => sameSession(row.ref, caller.ref));
  if (own?.attention || !isDeepStrictEqual(claudeProcesses.get(key), { pid: caller.pid, procStart: caller.procStart }))
    return "caller";
  const claude = snapshot.sessions.filter(row => row.ref.source.runtime === "claude");
  if (claude.length !== claudeProcesses.size || claude.some(row => !claudeProcesses.has(sessionKey(row.ref)))
    || [...startDirs.keys()].some(id => !claudeProcesses.has(id))) return "process-coverage";
  let physicalDirectories;
  try { physicalDirectories = directories(snapshot, startDirs); } catch { return "directories"; }
  if (!physicalDirectories) return "directories";
  if (!currentClaudeWriter(caller, { ...inventory, physicalDirectories, startDirs }, workspace)) return "participation";

  // The full snapshot must pass participation before unrelated sessions can be omitted from the stability check.
  const sessions = snapshot.sessions.filter(row => sameSession(row.ref, caller.ref));
  const start = startDirs.get(key);
  return {
    inventory, native: nativeScope({ ...snapshot, sessions }),
    paths: new Map(sessions.map(({ cwd }) => [cwd, physicalDirectories.get(cwd)])),
    start, initial: start && physicalDirectories.get(start),
  };
}

export async function observePlanScope(git: Git, caller: ClaudeEntryReceipt, readers: Readers, first: NativeWorkspace) {
  const signal = AbortSignal.timeout(15_000);
  const next = await readers.refreshWorkspace();
  if (!next.ok || signal.aborted) return "workspace-refresh";
  // A stale registration is still relevant if the actor was live in either scan.
  const sessions = [...first.snapshot.sessions, ...next.value.snapshot.sessions];
  const inventory = readWriterInventory(git, caller.cwd, readers, sessions, signal);
  if (!inventory.ok) return "inventory";
  const before = planScope(caller, inventory.value, first);
  if (typeof before === "string") return before;
  const after = planScope(caller, inventory.value, next.value);
  if (typeof after === "string") return after;
  if (signal.aborted || !isDeepStrictEqual(before, after)) return "scope";
  return { scope: after, snapshot: next.value.snapshot };
}
