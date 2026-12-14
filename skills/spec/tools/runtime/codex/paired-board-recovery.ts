import { lstatSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { readHolder } from "../../claims/remote";
import { sameHolder } from "../../claims/remote-payload";
import { sessionBinding, type ManagedBoardDeps, type ManagedBoardResult } from "../../commands/managed-board";
import { writeManagedProgress, type ProgressRecovery } from "../../commands/managed-progress";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { systemGitSeams, type GitSeams } from "../../core/git-seams";
import { publishedFeature } from "../../publish/managed-handoff";
import { isPlainObject, parseDoc } from "../../record/document";
import { listOutbox, outboxDir, queueIntent } from "../../record/outbox";
import type { RecordPort } from "../../record/ref";
import { firstPush, reconcileAttempt, trackPush, type Attempt } from "../../record/replay";
import { boardWriter } from "../../sessions/board-writer";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { BoardScope } from "./paired-board";

export type RecoveryMode = "reconcile" | "retry";
export interface ProgressPin { head: string; board: string; published?: string }
export interface RecoveryScope {
  mode: RecoveryMode;
  n: number;
  attempt: Attempt;
  head: string;
  base: string;
}

const COMMAND = "paired-progress";
const CHANGED = { kind: "failed", reason: "pending progress or checkout changed, reconcile before retrying" } as const;

function currentHead(git: Git) {
  const head = git.out(["rev-parse", "HEAD"]);
  return head.ok && fullCommit(head.value) ? head.value : undefined;
}

type ProgressWriter = Pick<BoardScope, "own" | "operation" | "common" | "holder">;
type RetainAttempt = (attempt: Attempt) => (() => boolean) | undefined;

export function progressIntent(scope: Pick<ProgressWriter, "own" | "operation">, head: string, base: string) {
  const actor = { ref: scope.own, host: hostname() };
  return { command: COMMAND, session: actor.ref.id, actor, args: { operation: scope.operation, head, base } };
}

export function trackedProgress(scope: ProgressWriter, pin?: ProgressPin, retainNote?: RetainAttempt): GitSeams {
  const dir = outboxDir(scope.common);
  return { recordPorts(git) {
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return;
    const branch = scope.operation.expected.local?.claim.branch;
    const current = () => pin?.published === undefined || (!!branch && fullCommit(pin.published)
      && (pin.head === pin.published || git.out(["--no-replace-objects", "merge-base", "--is-ancestor", pin.published, pin.head]).ok)
      && publishedFeature(git, branch, pin.published));
    let delivery: RecordPort | undefined;
    return { read: ports.read, port: {
      ...ports.port,
      commit(base, changes, message) {
        const head = currentHead(git);
        if (!head || base.kind !== "at" || (pin && (base.sha !== pin.board || head !== pin.head)) || !current())
          return { ok: false, reason: CHANGED.reason };
        const intent = progressIntent(scope, head, base.sha);
        let intact: (() => boolean) | undefined;
        delivery = firstPush(ports.port, intent, {
          current: () => currentHead(git) === head && sameHolder(readHolder(git, hostname()), scope.holder)
            && current() && (!intact || intact()),
          reserve(attempt) {
            if (retainNote) {
              intact = scope.operation.action === "note" ? retainNote(structuredClone(attempt)) : undefined;
              if (!intact || !intact()) throw Error("Cannot retain the exact phase note attempt");
            }
            const now = new Date();
            const queued = { ...intent, attempt };
            const n = queueIntent(dir, queued, now);
            return { file: join(dir, n + ".json"), text: JSON.stringify({ ...queued, n, queuedAt: now.toISOString() }) };
          },
        }).port;
        return delivery.commit(base, changes, message);
      },
      push: (commit, lease) => delivery?.push(commit, lease) ?? CHANGED,
    } };
  } };
}

export function pendingProgress(scope: BoardScope, mode: RecoveryMode) {
  const dir = outboxDir(scope.common);
  const entries = listOutbox(dir, [scope.own.source]);
  const [entry] = entries;
  if (entries.length !== 1 || !entry?.attempt || entry.command !== COMMAND || entry.blocked || entry.refused !== undefined
    || !isPlainObject(entry.args)) return;
  const { head, base } = entry.args;
  if (typeof head !== "string" || !fullCommit(head) || typeof base !== "string" || !fullCommit(base)) return;
  const { n, attempt } = entry;
  const file = join(dir, n + ".json");
  const text = readIfPresent(file);
  if (!text || !lstatSync(file).isFile() || !isDeepStrictEqual(parseDoc(text), entry)) return;
  const intent = progressIntent(scope, head, base);
  if (!isDeepStrictEqual(entry, parseDoc(JSON.stringify({ ...intent, n, attempt, queuedAt: entry.queuedAt })))) return;
  return { scope: { mode, n, attempt, head, base }, file, text, entry };
}

type Pending = NonNullable<ReturnType<typeof pendingProgress>>;

export async function recoverProgress(scope: BoardScope, deps: ManagedBoardDeps, pending: Pending,
  pin?: ProgressPin & { current?(): boolean; verifyRecovery?(sha: string): Promise<boolean> }): Promise<ManagedBoardResult> {
  const { cwd, operation, own } = scope;
  const { runner, installations, inspectCandidate } = deps;
  const { file, entry, scope: { attempt, head, base, mode } } = pending;
  const git = gitAt(cwd, runner);
  const result = await withWorkspaceLease(cwd, runner, async verifyLease => {
    const writer = { projectDir: cwd, runner, own, installations, inspectCandidate, verifyLease };
    const boardSession = sessionBinding(writer, operation.generation, deps);
    const bound = { ...deps, boardSession };
    const { problem } = boardWriter(bound);
    if (problem) return { ok: false, reason: problem };
    const recovery: ProgressRecovery = {
      file, text: pending.text,
      check(port, tip) {
        if ((pin?.current && !pin.current()) || readIfPresent(file) !== pending.text) return CHANGED;
        if (pin && (tip.kind !== "at" || tip.sha !== pin.board || currentHead(git) !== pin.head || head !== pin.head)) return CHANGED;
        const prior = reconcileAttempt(port, tip, entry, attempt);
        if (prior) return prior;
        if (mode !== "retry") return { kind: "failed", reason: "progress not confirmed, authorize a retry separately" };
        if (tip.kind !== "at" || tip.sha !== base || currentHead(git) !== head) return CHANGED;
      },
    };
    const seams: GitSeams = { recordPorts(git) {
      const ports = systemGitSeams.recordPorts(git);
      if (!ports) return;
      const port = trackPush(ports.port, entry, (next, lease) => {
        const text = JSON.stringify({ ...entry, attempt: next });
        if (mode !== "retry" || !changeIfUnchanged(file, pending.text, text)) return CHANGED;
        recovery.text = text;
        if (!boardSession.verifyLease().ok || currentHead(git) !== head || readIfPresent(file) !== text) return CHANGED;
        const pushed = ports.port.push(next.commit, lease);
        return pushed.kind === "refused" ? CHANGED : pushed;
      });
      return { ...ports, port };
    } };
    const written = await writeManagedProgress(cwd, operation, { ...bound, recovery, seams });
    if (!written.ok) return written;
    if (pin?.verifyRecovery) {
      const sha = written.value.kind === "landed" ? written.value.sha : mode === "reconcile" ? attempt.commit : undefined;
      if (!sha || !await pin.verifyRecovery(sha)) return { ok: false, reason: CHANGED.reason };
    }
    if (!boardSession.verifyLease().ok || (pin?.current && !pin.current()) || !removeIfUnchanged(file, recovery.text)) return { ok: false, reason: CHANGED.reason };
    return written;
  });
  return { ...result, attemptedBy: entry.actor };
}
