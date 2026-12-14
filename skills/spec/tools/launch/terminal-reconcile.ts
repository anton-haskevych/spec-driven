import { realpathSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../claims/atomic-file";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { sameSession, sameSource, sessionKey } from "../runtime/identity";
import type { RuntimeSession, SourceRef } from "../runtime/sessions";
import { writerSessionRefusal } from "../runtime/writer-state";
import type { ManagedTreeDeps, ManagedTreeObservation } from "../trees/managed-state";
import { withWorkspaceLease } from "../workspaces/coordination";
import { loadProtectedWorkspaces } from "../workspaces/list";
import {
  interactiveFile, pendingInteractiveLaunches, validRoot, type InteractiveRoot, type PendingInteractiveLaunch,
} from "./managed-terminal-state";

type Attempt = Pick<PendingInteractiveLaunch, "id" | "target">;

export type TerminalReceipt = Attempt & (
  | { kind: "not-created" }
  | { kind: "fresh-root"; root: InteractiveRoot; state: "live" | "closed" }
);

export interface TerminalReader {
  source: SourceRef;
  // Only positive native evidence of rejection or termination can release a reservation.
  // A missing thread or missing reply must return no receipt.
  read(id: string): Promise<Result<readonly TerminalReceipt[]>>;
}

type Workspace = Pick<ManagedTreeDeps, "runner" | "own" | "sources" | "verifyWriter" | "refreshSessions">;
type Live = Pick<ManagedTreeObservation, "snapshot" | "startDirs">;
type Reconciled =
  | { kind: "not-created" }
  | { kind: "closed"; root: InteractiveRoot }
  | { kind: "observed"; root: InteractiveRoot; status: "busy" | "idle" };

const unknown = { ok: false, reason: "interactive outcome unknown; preserve the pending launch" } as const;
const changed = { ok: false, reason: "pending interactive launch changed" } as const;
const ambiguous = { ok: false, reason: "ambiguous interactive launch evidence" } as const;
const busy = { ok: false, reason: "pending interactive checkout is busy" } as const;

function occupies(path: string, cwd: string): boolean {
  if (!isAbsolute(path)) throw Error("missing session directory");
  const actual = realpathSync(path);
  return actual === cwd || actual.startsWith(cwd + sep);
}

function decide(record: PendingInteractiveLaunch, proof: TerminalReceipt, live: Live): Result<Reconciled> {
  const { id, target, observed } = record;
  const root = proof.kind === "fresh-root" ? proof.root : undefined;
  if (observed && !isDeepStrictEqual(observed, root)) return ambiguous;
  if (proof.kind === "not-created") {
    if (!isDeepStrictEqual(proof, { kind: "not-created", id, target })) return unknown;
  } else if (!validRoot(root, target)
    || !isDeepStrictEqual(proof, { kind: "fresh-root", id, target, root, state: proof.state })) return unknown;

  let found: RuntimeSession | undefined;
  for (const session of live.snapshot.sessions) {
    const start = live.startDirs.get(sessionKey(session.ref));
    if (start === undefined || (start !== null && !isAbsolute(start))) return unknown;
    if (root && sameSession(root.ref, session.ref)) {
      if (session.cwd !== target.cwd || (start !== null && realpathSync(start) !== target.cwd)
        || session.parent || session.continuation || !["busy", "idle"].includes(session.status)) return ambiguous;
      found = session;
    } else if (occupies(session.cwd, target.cwd) || (start !== null && occupies(start, target.cwd))) return busy;
  }
  if (proof.kind === "not-created") return { ok: true, value: { kind: "not-created" } };
  if (proof.state === "closed") return found ? busy : { ok: true, value: { kind: "closed", root: proof.root } };
  if (proof.state !== "live" || !found) return unknown;
  const status = found.attention || found.status === "busy" ? "busy" : "idle";
  return { ok: true, value: { kind: "observed", root: proof.root, status } };
}

export function reconcileInteractiveLaunch(
  projectDir: string, attempt: Attempt, deps: { workspace: Workspace; terminal: TerminalReader },
): Promise<Result<Reconciled>> {
  const { workspace, terminal } = deps;
  const { runner } = workspace;
  const { id, target } = structuredClone(attempt);
  const { own, sources } = structuredClone({ own: workspace.own, sources: workspace.sources });
  const bound = () => sameSource(target.installation.source, terminal.source)
    && sources.some(source => sameSource(source, terminal.source))
    && isDeepStrictEqual(own, workspace.own) && isDeepStrictEqual(sources, workspace.sources);
  return withWorkspaceLease<Reconciled>(projectDir, runner, async verifyLease => {
    try {
      const git = gitAt(projectDir, runner);
      const state = stateDir(git);
      if (!state.ok || !bound() || !workspace.verifyWriter(verifyLease).ok) return unknown;
      const saved = pendingInteractiveLaunches(state.value);
      if (!saved.ok) return saved;
      const record = saved.value.find(row => row.id === id);
      if (!record || !isDeepStrictEqual(record.target, target)) return changed;
      const receipts = structuredClone(await terminal.read(id));
      if (!receipts.ok || !Array.isArray(receipts.value) || !receipts.value.length) return unknown;
      const [proof] = receipts.value;
      if (!proof || receipts.value.length !== 1) return ambiguous;
      if (proof.kind === "fresh-root" && (sameSession(own, proof.root.ref)
        || saved.value.some(row => row.id !== id && row.observed && sameSession(row.observed.ref, proof.root.ref)))) return ambiguous;
      const fresh = await workspace.refreshSessions();
      if (!fresh.ok) return unknown;
      const refusal = writerSessionRefusal(git, { projectDir, snapshot: fresh.value.snapshot, own, sources, rollback: false });
      if (refusal) return { ok: false, reason: refusal };
      const trees = loadProtectedWorkspaces(git);
      if (!trees.ok || !trees.value.some(tree => tree.path === target.cwd && tree.branch === target.branch)) return changed;
      const outcome = decide(record, proof, fresh.value);
      if (!outcome.ok) return outcome;
      if (!workspace.verifyWriter(verifyLease).ok || !bound() || !verifyLease().ok) return changed;
      const current = pendingInteractiveLaunches(state.value);
      if (!current.ok || !isDeepStrictEqual(current.value, saved.value)) return changed;
      const file = interactiveFile(state.value, target.branch);
      const before = JSON.stringify(record);
      const after = outcome.value.kind === "observed" ? JSON.stringify({ ...record, observed: outcome.value.root }) : undefined;
      return before === after || changeIfUnchanged(file, before, after) ? outcome : changed;
    } catch { return unknown; }
  });
}
