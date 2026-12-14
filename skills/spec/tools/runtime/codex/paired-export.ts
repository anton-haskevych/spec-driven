import { pushVerifiedRecord } from "../../record/verified-push";
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { MANAGED_SOURCE, managedSourcePlan, readManagedSource } from "../../cards/intents";
import { readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { managedBoard, sessionBinding, type ManagedBoardResult } from "../../commands/managed-board";
import { previewExport, type ExportDeps, type ExportRequest, type ExportScope } from "../../commands/managed-export";
import { recordCommand, systemRecordDeps } from "../../commands/record";
import { fullCommit } from "../../core/commit";
import { systemGitSeams } from "../../core/git-seams";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { INTENT_PLANNERS, managedCardRunners } from "../../plan/intents";
import { readWritablePlan } from "../../plan/state-source";
import { isPlainObject, parseDoc } from "../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { readRecordCopy } from "../../record/mirror";
import { listOutbox, outboxDir, OUTBOX_LOCK, UNREADABLE, type IntentRunners, type OutboxEntry } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { reconcileAttempt, sameReceipt } from "../../record/replay";
import { openRecordView } from "../../record/view";
import { boardWriter } from "../../sessions/board-writer";
import { sameActor, type SessionActor } from "../../sessions/session-doc";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { ActiveFieldSelection } from "../claude/active-field";
import type { SourceRef } from "../sessions";
import { writerSessionRefusal } from "../writer-state";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { bindBoardWriter, systemBoardWriter } from "./paired-board-writer";

type Maintenance = { generation: string; tip: string } & ({ action: "status" | "sync" } | { action: "drop" | "reconcile-source"; n: number });
export type PairedExport = ExportRequest | Maintenance;
type Writer = Pick<Extract<Awaited<ReturnType<typeof bindBoardWriter>>, { ok: true }>, "scope" | "bound" | "git">;
export type RecordScope = Omit<BoardScope, "operation" | "recovery"> & {
  operation: PairedExport;
  preview: ExportScope | { entries: OutboxEntry[] };
};
type MaintenanceResult = { kind: "status" | "synced" | "dropped"; sha: string; pending: number; line: string };
type Outcome = ManagedBoardResult | (Result<MaintenanceResult> & { attemptedBy?: SessionActor });
const changed = { ok: false, reason: "record, files or pending changes differ from the approved preview" } as const;
const denied = { ok: false, reason: "exact authority for this writer and record operation required" } as const;

function valid(request: PairedExport) {
  const { generation, tip, action } = request;
  if (typeof generation !== "string" || !generation.trim() || typeof tip !== "string" || !fullCommit(tip)) return false;
  if ("spec" in request) {
    const { spec, branch, head } = request;
    return (action === "export" || action === "unjoin") && typeof spec === "string" && SPEC_NAME.test(spec)
      && typeof head === "string" && fullCommit(head) && typeof branch === "string" && !!branch.trim()
      && isDeepStrictEqual(request, { action, generation, tip, spec, head, branch });
  }
  if (action === "drop" || action === "reconcile-source") return Number.isSafeInteger(request.n) && request.n > 0
    && isDeepStrictEqual(request, { action, generation, tip, n: request.n });
  return (action === "status" || action === "sync") && isDeepStrictEqual(request, { action, generation, tip });
}

function pending(writer: Writer) {
  return recordQueue(writer.scope.common, writer.bound.installations.map(({ source }) => source));
}

export function recordQueue(common: string, sources: readonly SourceRef[]) {
  const dir = outboxDir(common);
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (!folder) return [];
  if (!folder.isDirectory()) return;
  const files = readdirSync(dir, { withFileTypes: true });
  if (files.some(f => !f.isFile() || lstatSync(join(dir, f.name)).nlink !== 1)) return;
  const entries = listOutbox(dir, sources);
  if (entries.length !== files.length) return;
  return entries.map(entry => {
    const file = join(dir, entry.n + ".json");
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || entry.blocked || !entry.actor || !Object.hasOwn(INTENT_PLANNERS, entry.command)
      || INTENT_PLANNERS[entry.command]?.(entry.args, true, entry.actor) === UNREADABLE) throw Error("unknown queued change");
    const text = readIfPresent(file);
    if (!text || !isDeepStrictEqual(parseDoc(text), entry)) throw Error("changed outbox entry");
    return { entry, file, text };
  });
}

type Queue = NonNullable<ReturnType<typeof pending>>;

function authorizedRunners(writer: Writer, queue: Queue, generation: string): IntentRunners {
  const all = managedCardRunners(writer.git, generation, writer.scope.cwd);
  const allowed: Record<string, IntentRunners[string]> = {};
  for (const command of new Set(queue.map(({ entry }) => entry.command))) {
    const runner = all[command];
    if (!runner) continue;
    allowed[command] = (args, managed, actor) => {
      if (!managed || (command === "tick" && isPlainObject(args) && args.unpushed)) return UNREADABLE;
      const exact = queue.some(({ entry }) => entry.command === command && entry.refused === undefined
        && isDeepStrictEqual(actor, entry.actor) && isDeepStrictEqual(args, entry.args));
      return exact ? runner(args, managed, actor) : UNREADABLE;
    };
  }
  return allowed;
}

async function maintain(writer: Writer, operation: Maintenance, queue: Queue, selected?: () => boolean): Promise<Outcome> {
  const { git, bound, scope: { cwd, own, common, holder } } = writer;
  const { runner, env, installations, inspectCandidate } = bound;
  const { generation, action, tip } = operation;
  const actor = { ref: own, host: holder.host };
  const result = await withWorkspaceLease<MaintenanceResult>(cwd, runner, async verifyLease => {
    const boardSession = sessionBinding({ projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease }, generation, bound);
    const initial = boardWriter({ boardSession, env });
    if (!initial.ref) return denied;
    const snapshot = await bound.refreshSessions();
    if (!snapshot.ok) return snapshot;
    const reason = writerSessionRefusal(git, { projectDir: cwd, own, sources: boardSession.sources, snapshot: snapshot.value, rollback: false });
    if (reason) return { ok: false, reason };
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return changed;
    const { port } = ports;
    const live = (current = tip) => isDeepStrictEqual(port.fetchTip(), { kind: "at", sha: current })
      && boardSession.verifyLease().ok && (!selected || selected());
    if (!live() || !isDeepStrictEqual(queue, pending(writer))) return changed;
    if (action === "reconcile-source") {
      const item = queue.find(row => row.entry.n === operation.n);
      if (!item || item.entry.command !== MANAGED_SOURCE || !item.entry.attempt || item.entry.refused !== undefined
        || !item.entry.actor || !sameActor(actor, item.entry.actor)) return denied;
      const source = readManagedSource(item.entry.args);
      const at = { kind: "at", sha: tip } as const;
      const previous = reconcileAttempt(port, at, item.entry, item.entry.attempt);
      const view = openRecordView(port, at);
      if (!source?.expectedTip || source.generation !== generation || !isDeepStrictEqual(source.actor, item.entry.actor)
        || !previous || !("unchanged" in previous) || !view.ok
        || !("unchanged" in managedSourcePlan({ ...source, expectedTip: tip })(view.value))) return changed;
      if (!live() || !isDeepStrictEqual(queue, pending(writer)) || !removeIfUnchanged(item.file, item.text)) return changed;
      return { ok: true, value: { kind: "synced", sha: tip, pending: queue.length - 1,
        line: "Verified the published source for #" + item.entry.n + " and cleared its local receipt." } };
    }
    if (action === "drop") {
      const item = queue.find(row => row.entry.n === operation.n);
      if (!item || !item.entry.refused || !item.entry.actor || !sameActor(actor, item.entry.actor)) return denied;
      const { file, text, entry } = item;
      if (entry.attempt && reconcileAttempt(port, { kind: "at", sha: tip }, entry, entry.attempt)) return changed;
      if (!live() || !isDeepStrictEqual(queue, pending(writer)) || !removeIfUnchanged(file, text)) return changed;
      return { ok: true, value: { kind: "dropped", sha: tip, pending: queue.length - 1, line: "record: dropped #" + entry.n } };
    }
    return syncRecord(writer, operation, queue, { ports, boardSession, selected, live });
  });
  return { ...result, attemptedBy: actor };
}

interface SyncContext {
  ports: NonNullable<ReturnType<typeof systemGitSeams.recordPorts>>;
  boardSession: ReturnType<typeof sessionBinding>;
  selected?: () => boolean;
  live(current: string): boolean;
}

async function syncRecord(writer: Writer, operation: Maintenance, queue: Queue, context: SyncContext): Promise<Result<MaintenanceResult>> {
  const { bound: { env, runner }, scope: { cwd, common } } = writer;
  const { action, generation } = operation;
  const { ports, boardSession, selected } = context;
  const { port } = ports;
  let current = operation.tip;
  const live = () => context.live(current);
  const [source] = queue;
  const guarded = selected && action === "sync";
  if (guarded && (queue.length !== 1 || source?.entry.command !== MANAGED_SOURCE)) return denied;
  let sent = false;
  let failed = false;
  const matches = () => !guarded || sent || (source && sameReceipt(outboxDir(common), source, OUTBOX_LOCK));
  const line = await recordCommand(cwd, [action], {
    ...systemRecordDeps(), env, runner, boardSession, runners: () => authorizedRunners(writer, queue, generation),
    seams: { recordPorts: () => ({ ...ports, port: {
      ...port,
      fetchTip() {
        if (!failed && live() && matches()) return { kind: "at", sha: current };
        failed = true;
        return { kind: "failed", reason: changed.reason };
      },
      push(commit, lease) {
        if (lease.kind !== "at" || lease.sha !== current || (guarded && (sent || !selected() || !boardSession.verifyLease().ok)))
          return { kind: "failed", reason: changed.reason };
        sent = true;
        const verify = guarded || (queue.length === 1 && source?.entry.command === "field");
        const pushed = verify ? pushVerifiedRecord(port, commit, lease) : port.push(commit, lease);
        if (pushed.kind === "pushed") current = commit;
        return pushed;
      },
    } }) },
  });
  const remaining = pending(writer);
  if (failed || !remaining || !live()) return changed;
  if (action === "sync" && (remaining.length || readRecordCopy(common, new Date())?.tip !== current)) {
    return { ok: false, reason: "record sync incomplete. " + line };
  }
  return { ok: true, value: { kind: action === "sync" ? "synced" : "status", sha: current, pending: remaining.length, line } };
}

export async function runPairedExport(input: InstalledSelection | ActiveFieldSelection, request: PairedExport,
  authorize: (scope: RecordScope) => Promise<Result<true>>,
  deps: PairedBoardDeps & Pick<ExportDeps, "snapshotGuard"> & { bindWriter?: typeof bindBoardWriter; current?: () => boolean } = systemBoardWriter): Promise<Outcome> {
  try {
    const operation = structuredClone(request);
    if (!valid(operation) || typeof authorize !== "function"
      || (deps.snapshotGuard && operation.action !== (typeof deps.snapshotGuard === "function" ? "export" : "unjoin"))) return denied;
    const skills = operation.action === "status" ? ["spec", "spec-status"] : ["spec", "spec-update"];
    const writer = "kind" in input ? operation.action === "sync"
      && (await import("../claude/active-field")).selectedActiveField(input, operation) : await (deps.bindWriter ?? bindBoardWriter)(input, skills, deps);
    if (!writer) return denied;
    if (!writer.ok) return writer;
    const { cwd, own, holder } = writer.scope;
    const port = gitRecordPort(writer.git);
    const tip = port?.fetchTip();
    if (!port || tip?.kind !== "at" || tip.sha !== operation.tip) return changed;
    const view = openRecordView(port, tip);
    if (!view.ok || !isDeepStrictEqual(view.value.doc(META_PATH), { layout: RECORD_LAYOUT })) return changed;
    const queue = pending(writer);
    if (!queue) return changed;
    let preview: RecordScope["preview"];
    if ("spec" in operation) {
      if (queue.length) return changed;
      const plan = readWritablePlan(view.value, operation.spec);
      if (operation.action === "unjoin" && (plan?.questions?.length || plan?.phases.some(p => p.handoff))) {
        return { ok: false, reason: "preserve board questions and handoffs before removing this plan" };
      }
      const actor = { ref: own, host: holder.host };
      const prepared = previewExport(operation, view.value, { projectDir: cwd, actor, who: holder.user }, deps.runner, writer.bound.now());
      if (!prepared.ok) return prepared;
      preview = prepared.value.scope;
    } else {
      preview = { entries: queue.map(row => row.entry) };
    }
    const intended = { ...writer.scope, operation, preview };
    const scope = structuredClone(intended);
    const approved = await authorize(scope);
    if (approved?.ok !== true || approved.value !== true || !isDeepStrictEqual(scope, intended)) return denied;
    if (!("spec" in operation)) return await maintain(writer, operation, queue, deps.current);
    return await managedBoard(cwd, operation, {
      ...writer.bound, snapshotGuard: deps.snapshotGuard,
      authorizeExport: scope => isDeepStrictEqual(scope, preview) ? { ok: true, value: true } : changed,
    });
  } catch { return { ok: false, reason: "record operation interrupted, reconcile files, pending changes and origin" }; }
}
