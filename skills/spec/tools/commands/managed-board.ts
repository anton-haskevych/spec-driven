import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import type { ManagedClaimDeps } from "../claims/managed";
import type { Env } from "../core/env";
import { gitAt, gitCommonDir } from "../core/git";
import { recordPortsOf, type Seamed } from "../core/git-seams";
import { hasMatchKey } from "../core/people";
import type { Result } from "../core/result";
import { focusBand, shipMode } from "../core/spec-meta";
import { allowedStatuses } from "../core/taxonomy";
import { managedCardRunners } from "../plan/intents";
import { readFieldIntent, type FieldIntent } from "../plan/ops/field";
import { sendApprovedPr, type PrStatusAuthority } from "../plan/pr-sync-send";
import { listOutbox, outboxDir } from "../record/outbox";
import { readRecord } from "../record/read";
import type { RecordPort } from "../record/ref";
import { sameSession } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { verifyWriter, type WriterContext } from "../runtime/writer-contract";
import { writerSessionRefusal } from "../runtime/writer-state";
import { boardWriter, type BoardSession } from "../sessions/board-writer";
import { sessionDocPath, type SessionActor, type SessionMode } from "../sessions/session-doc";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { writeManagedCards, type CardRequest } from "./managed-cards";
import { writeManagedCompletion, type CompletionRequest, type ConfirmDeployment } from "./managed-completion";
import { writeManagedExport, type ExportDeps, type ExportRequest, type ExportWritten } from "./managed-export";
import { writeManagedPrSync, type PrSyncDeps, type PrSyncRequest } from "./managed-pr-sync";
import { writeManagedPlan, type JoinedProgress, type ManagedPlanRequest } from "./managed-plan";
import { writeManagedQuestion, type QuestionDeps, type QuestionRequest } from "./managed-questions";
import { writeManagedProgress, type ProgressRequest } from "./managed-progress";
import { recordCommand, systemRecordDeps } from "./record";
import { sessionCommand } from "./session";
import { writeJoinedField, type FieldWritten, type FieldWriteDeps } from "./spec-field-write";

type Registration = { action: "register"; mode: SessionMode; spec: string; title?: string };
type Operation = { action: "pr-status" } | Registration | CompletionRequest | PrSyncRequest | ManagedPlanRequest | ExportRequest | QuestionRequest | ProgressRequest | CardRequest | { action: "end" } | { action: "sync" | "status" }
  | { action: "field"; intent: Omit<FieldIntent, "expected">; prior?: string | null };

export type ManagedBoardRequest = Operation & { generation: string };

type ClaimReaders = Partial<Pick<ManagedClaimDeps, "holder" | "read">>;
type Permissions = JoinedProgress & Pick<QuestionDeps, "readConfirmedAnswer"> & Pick<ExportDeps, "authorizeExport" | "snapshotGuard">
  & Partial<Pick<PrSyncDeps, "readPr">> & { confirmDeployment?: ConfirmDeployment; prStatus?: PrStatusAuthority };
export interface ManagedBoardDeps extends Omit<WriterContext, "projectDir" | "verifyLease">, Seamed, ClaimReaders, Permissions {
  env: Env;
  now(): Date;
  refreshSessions(): Promise<Result<SessionSnapshot>>;
  readClaudeInitiator?(): Result<{ binding?: SessionRef }>;
}

type Outcome = Exclude<FieldWritten, { kind: "refused" }>
  | ExportWritten
  | { kind: "registered"; sha: string; line: string }
  | { kind: "ended"; line: string }
  | { kind: "status"; line: string; pending: number }
  | { kind: "synced"; line: string; sha?: string };

type Bound = FieldWriteDeps & ClaimReaders & Permissions & { boardSession: BoardSession };
export type ManagedBoardResult = Result<Outcome> & { attemptedBy?: SessionActor };

export async function managedBoard(projectDir: string, input: ManagedBoardRequest, deps: ManagedBoardDeps): Promise<ManagedBoardResult> {
  let attemptedBy: SessionActor | undefined;
  try {
    const request = structuredClone(input);
    const { runner, inspectCandidate } = deps;
    const { own, installations } = structuredClone({ own: deps.own, installations: deps.installations });
    const result = await withWorkspaceLease<Outcome>(projectDir, runner, async (verifyLease) => {
      const { crewWriter, exclusive } = deps;
      if (exclusive && !crewWriter) return { ok: false, reason: "assigned crew writer required" };
      if (crewWriter) {
        const { spec, id } = crewWriter.handle.reservation.target;
        const allowed = request.action === "register" ? request.mode === "execute" && request.spec === spec
          : (request.action === "tick" || request.action === "note") && request.spec === spec && request.phase === id;
        if (!allowed) return { ok: false, reason: "operation outside crew assignment" };
      }
      const writer = { projectDir, runner, own, installations, inspectCandidate, verifyLease, crewWriter, exclusive };
      const boardSession = sessionBinding(writer, request.generation, deps);
      const bound: Bound = {
        runner, boardSession, env: deps.env, now: () => deps.now(), seams: deps.seams, holder: deps.holder, read: deps.read,
        prStatus: deps.prStatus, confirmDeployment: deps.confirmDeployment, readJoinedProgress: deps.readJoinedProgress,
        readConfirmedAnswer: deps.readConfirmedAnswer, authorizeExport: deps.authorizeExport, snapshotGuard: deps.snapshotGuard, readPr: deps.readPr,
      };
      const initial = boardWriter(bound);
      if (initial.problem) return { ok: false, reason: initial.problem };
      const snapshot = await deps.refreshSessions();
      if (!snapshot.ok) return snapshot;
      const reason = writerSessionRefusal(gitAt(projectDir, runner), {
        projectDir, sources: boardSession.sources, own, snapshot: snapshot.value,
        rollback: request.action === "unjoin" && typeof deps.snapshotGuard === "object",
      });
      if (reason) return { ok: false, reason };
      const verified = boardSession.verifyLease();
      if (!verified.ok) return verified;
      attemptedBy = { ref: own, host: hostname() };
      return execute(projectDir, request, bound);
    });
    return { ...result, attemptedBy };
  } catch {
    return { ok: false, attemptedBy, reason: "board operation interrupted; verify origin and pending changes before retrying" };
  }
}

export function sessionBinding(writer: WriterContext, generation: string, deps: ManagedBoardDeps): BoardSession {
  const { own, installations } = writer;
  const sources = installations.map(({ source }) => source);
  const verifyLease: VerifyLease = () => {
    const identity = resolveIdentity({ env: deps.env, binding: own, sources });
    if (!identity.ok) return identity;
    if (!sameSession(deps.own, own)) return { ok: false, reason: "initiating board session changed" };
    if (own.source.runtime === "claude") {
      const observed = deps.readClaudeInitiator?.();
      if (!observed?.ok || !observed.value.binding || !sameSession(observed.value.binding, own)) {
        return { ok: false, reason: "cannot verify initiating Claude session" };
      }
    } else if (!deps.env.CODEX_THREAD_ID) return { ok: false, reason: "missing native board session identity" };
    return verifyWriter(writer, generation);
  };
  const ancestry = own.source.runtime === "claude" && !deps.env.CLAUDE_CODE_SESSION_ID ? deps.readClaudeInitiator : undefined;
  const binding = { own, sources, verifyLease, readClaudeInitiator: ancestry };
  return binding;
}

async function execute(dir: string, request: ManagedBoardRequest, bound: Bound): Promise<Result<Outcome>> {
  switch (request.action) {
    case "pr-status": {
      const { prStatus, readPr } = bound;
      if (!prStatus || !readPr) return { ok: false, reason: "Exact PR sync approval required." };
      const board = recordPortsOf(gitAt(dir, bound.runner), bound);
      if (!board) return { ok: false, reason: "no board record port" };
      return sendApprovedPr(dir, prStatus.proposal, {
        ...bound, readPr, board, write: writeManagedPrSync, pending: prStatus.pending, authorize: prStatus.authorize,
      });
    }
    case "pr-sync":
      if (!bound.readPr) return { ok: false, reason: "verified PR reader required" };
      return writeManagedPrSync(dir, request, { ...bound, readPr: bound.readPr });
    case "plan": return writeManagedPlan(dir, request, bound);
    case "export":
    case "unjoin": return writeManagedExport(dir, request, bound);
    case "ask":
    case "answer":
    case "park":
    case "unpark": return writeManagedQuestion(dir, request, bound);
    case "card-idea":
    case "card-import":
    case "card-update":
    case "card-source": return writeManagedCards(dir, request, bound);
    case "verify-phase":
    case "deployed": return writeManagedCompletion(dir, request, bound);
    case "note":
    case "tick": return writeManagedProgress(dir, request, bound);
    case "field": {
      const intent = readFieldIntent(request.intent);
      if (!intent || intent.expected !== undefined || !isDeepStrictEqual(intent, request.intent) || !validField(dir, intent)) {
        return { ok: false, reason: "invalid board field change" };
      }
      const change = request.prior === undefined ? intent : { ...intent, expected: request.prior };
      const result = await writeJoinedField(dir, change, bound);
      if (!result) return { ok: false, reason: "managed board field requires a joined spec" };
      if (result.kind === "refused") return { ok: false, reason: [...result.notes, result.reason].join("\n") };
      return { ok: true, value: result };
    }
    case "register": return register(dir, request, bound);
    case "end": return end(dir, bound);
    case "status":
    case "sync": return record(dir, request.action, bound, request.generation);
    default: return { ok: false, reason: "unsupported board operation" };
  }
}

async function record(dir: string, action: "sync" | "status", bound: Bound, generation: string): Promise<Result<Outcome>> {
  const git = gitAt(dir, bound.runner);
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  const line = await recordCommand(dir, [action], {
    ...systemRecordDeps(), ...bound, runners: (git) => managedCardRunners(git, generation, dir),
  });
  const ports = recordPortsOf(git, bound);
  const current = action === "sync" && ports ? readRecord(ports.read, { fetch: true, now: bound.now() }) : undefined;
  const held = bound.boardSession.verifyLease();
  if (!held.ok) return held;
  const pending = listOutbox(outboxDir(common.value), bound.boardSession.sources).length;
  if (action === "status") return { ok: true, value: { kind: "status", line, pending } };
  if (!pending && current?.kind === "none" && !current.problem) return { ok: true, value: { kind: "synced", line } };
  if (!pending && current?.kind === "read" && current.live && current.view.tip.kind === "at") {
    return { ok: true, value: { kind: "synced", sha: current.view.tip.sha, line } };
  }
  return { ok: false, reason: "cannot confirm board sync. " + line };
}

function validField(dir: string, { spec, key, value }: FieldIntent): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec)) return false;
  switch (key) {
    case "owner": return value === null || (hasMatchKey(value) && value.trim() === value);
    case "focus": return value === null || focusBand(value) === value;
    case "ship": return shipMode(value) === value;
    case "status": {
      const allowed = allowedStatuses(dir);
      return !!value && (!allowed.length || allowed.includes(value));
    }
  }
}

async function register(dir: string, request: Registration, bound: Bound): Promise<Result<Outcome>> {
  const ports = recordPortsOf(gitAt(dir, bound.runner), bound);
  if (!ports) return { ok: false, reason: "board registration requires origin" };
  let sha: string | undefined;
  const port: RecordPort = {
    ...ports.port,
    push(commit, lease) {
      const pushed = ports.port.push(commit, lease);
      if (pushed.kind === "pushed") sha = commit;
      return pushed;
    },
  };
  const args = ["register", request.mode, request.spec];
  if (request.title) args.push("--title", request.title);
  const line = await sessionCommand(dir, args, { ...bound, seams: { recordPorts: () => ({ ...ports, port }) } });
  return sha ? { ok: true, value: { kind: "registered", sha, line } } : { ok: false, reason: line };
}

async function end(dir: string, bound: Bound): Promise<Result<Outcome>> {
  const line = await sessionCommand(dir, ["end"], bound);
  const ports = recordPortsOf(gitAt(dir, bound.runner), bound);
  if (!ports) return { ok: false, reason: line };
  const current = readRecord(ports.read, { fetch: true, now: bound.now() });
  const held = bound.boardSession.verifyLease();
  if (!held.ok) return held;
  const absent = current.kind === "none" ? current.problem === undefined
    : current.kind === "read" && current.live && current.view.version(sessionDocPath(bound.boardSession.own)) === undefined;
  return absent ? { ok: true, value: { kind: "ended", line } }
    : { ok: false, reason: "cannot confirm session removal on origin. " + line };
}
