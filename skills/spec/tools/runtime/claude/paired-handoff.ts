import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { withNativePublication } from "../../commands/managed-handoff";
import { freshNotes, noPriorNotes } from "../../commands/managed-pickup-fresh";
import { isRecord } from "../../core/frontmatter";
import { noteBody, noteFileText } from "../../core/handoff-note";
import { phaseInFlightFile } from "../../core/in-flight";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { loadSpecStateFromFiles } from "../../core/spec-state";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { cycleReaders } from "../codex/cycle-readers";
import { fileProgress } from "../codex/file-progress";
import { entryTips } from "../codex/managed-entry-claim";
import { readEntry } from "../codex/managed-entry-intent";
import { claudeFileRetry, hasRejection, recordClaudeRejection, type ClaudeAttempt } from "../codex/pre-send-recovery";
import { runSharedHandoff } from "../codex/shared-handoff";
import { fileCommits, type FileHistory } from "../codex/shared-handoff-scope";
import { fileHandoffNote, withManagedEdit } from "../managed-edit";
import { sendActiveJoined } from "./active-handoff-joined";
import { activeHandoffReaders } from "./active-handoff-readers";
import type { ClaudePairedDeps } from "./paired-entry";
import { runClaudeJoined, type JoinedApproval } from "./paired-joined";
import { attempt, notePin } from "./file-bindings";
import { bindClaudeStep, validClaudeDecision, type ActiveClaudeAuthority, type ClaudeAuthority, type ClaudeDecision,
  type ClaudeStepInput, type ClaudeStepScope } from "./paired-progress-entry";

type Input = ClaudeStepInput & (
  | { action: "file-note"; note: string }
  | { action: "handoff" }
  | { action: "publish" | "reconcile"; note: string }
);
type Scope = ClaudeStepScope & { path: string; note: string } & (
  | { action: "file-note" }
  | JoinedApproval
  | { action: "handoff"; history: FileHistory; noteTurn: string; retry?: ClaudeAttempt & { fingerprint: string; rejected?: true }; destination: {
      originKey: string; branch: string; docs: string; release: true; endRegistration: boolean;
    } }
);
export type ClaudeHandoffAuthority = ClaudeAuthority<Scope>;
export type ActiveHandoffAuthority = ActiveClaudeAuthority<Scope>;
type Protection = "record" | "retry" | "retry-feature";
type Sender = { kind: "init"; authority: ClaudeHandoffAuthority; protection?: never }
  | { kind: "active"; authority: ActiveHandoffAuthority; protection?: Protection };

const stale = { ok: false, reason: "Verify the Claude pickup, work commit, guarded note and exact handoff approval." } as const;
const interrupted = { ok: false, reason: "Preserve work and reconcile publication, claim and registration before retrying." } as const;

export function validClaudeHandoff(scope: Scope, decision: ClaudeDecision<Scope>) {
  const earlier = scope.action === "handoff" ? [scope.noteTurn, ...(scope.retry ? [scope.retry.turn] : [])]
    : scope.action === "publish" && scope.featureRetry ? [scope.featureRetry.turn] : [];
  return validClaudeDecision(scope, decision, earlier);
}

export function validActiveHandoff(scope: Scope, decision: ClaudeDecision<Scope>) {
  if (scope.selectionId !== scope.caller.selectionId) return false;
  if (scope.action === "handoff" && !scope.retry && scope.noteTurn === decision.turn)
    return validClaudeDecision(scope, decision);
  return validClaudeHandoff(scope, decision);
}

async function bind(input: Input, sender: Sender, deps?: ClaudePairedDeps) {
  const { cwd, generation, request, receipt, action } = input;
  const joined = action === "publish" || action === "reconcile";
  const body = action !== "handoff" && typeof input.note === "string" && noteBody(input.note);
  if ((!joined && action !== "handoff" && action !== "file-note")
    || (action !== "handoff" && !body) || (joined && (input.note !== body || receipt.registration.kind !== "registered"))
    || !isDeepStrictEqual(input, { cwd, generation, request, receipt, action, ...(action !== "handoff" && { note: input.note }) })) return;
  if (sender.protection && !(action === "handoff" && ["record", "retry"].includes(sender.protection))
    && !(action === "publish" && ["record", "retry-feature"].includes(sender.protection))) return;
  const retryMode = sender.protection === "retry-feature" ? "joined" : sender.protection === "retry";
  const validate = sender.kind === "active" ? validActiveHandoff : validClaudeHandoff;
  const held = await bindClaudeStep(input, "handoff", sender.authority, validate, deps, sender.kind, retryMode);
  if (!held || joined !== (held.plan.kind === "joined")) return;
  const { selection, holder, common, target, head, plan, baseRequest, proof, op, git, file, marker, before,
    commonScope, ports, approve, roots } = held;
  const { spec, phase } = target;
  const { caller } = commonScope;
  const { claudeRoot } = roots;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  if (joined) {
    if (before !== undefined) return;
    if (sender.kind === "active") {
      const protection = sender.protection;
      if (protection === "retry") return;
      return { joined: () => sendActiveJoined(held, action, input.note, deps, protection) };
    }
    return { joined: () => runClaudeJoined({
      selection, caller, holder, target, head, receipt, generation, action, note: input.note, git, ports,
      entry: proof, file, read: sender.authority.read.bind(sender.authority),
    }, async proposal => !!await approve({ ...commonScope, ...proposal, note: input.note }), deps) };
  }
  if (target.head === head) return;
  if (action === "file-note" && git.run(["--no-replace-objects", "diff", "--quiet", target.head, head, "--"]).code !== 1) return;
  const ticks = readEntry(file + ".ticks");
  const progress = ticks === undefined ? undefined : fileProgress(git, cwd, target, file, receipt);
  if (ticks !== undefined && (!progress?.history || receipt.registration.kind !== "registered")) return;
  const path = relative(cwd, join(folder.dir, phaseInFlightFile(phase)));
  const first = target.fresh && action === "file-note";
  if (first) {
    const current = loadSpecStateFromFiles(folder).phases.find(row => row.id === phase);
    if (!current || !noPriorNotes(git, cwd, { ...target, head }, freshNotes(folder.dir, current))) return;
  }
  const committed = first ? undefined : git.run(["--no-replace-objects", "show", head + ":" + path]);
  if (committed?.code || hasUncommittedChanges(cwd, systemRunner)) return;
  const note = action === "file-note" ? noteFileText(input.note, committed?.stdout, phase) : committed?.stdout;
  if (!note || !noteBody(note) || (action === "file-note" && note === committed?.stdout)) return;
  const handoff = { ...baseRequest, plan, action: "handoff", head, receipt, note } as const;
  const installed = { ...baseRequest, executionPath: claudeRoot, receipt, note };
  const step = action === "file-note" ? { ...installed, action, args: [request] } : { ...handoff, executionPath: claudeRoot };
  const readers = sender.kind === "active" ? activeHandoffReaders(held, action === "handoff")
    : cycleReaders({ request: step, selection, holder, common }, ports);
  let scope: Scope;
  let retry: ReturnType<typeof claudeFileRetry>;
  if (action === "file-note") {
    if (before !== undefined) return;
    scope = { ...commonScope, path, note, action };
  } else {
    const pin = parseJson(before ?? "");
    const commits = fileCommits(git, target.head, head, path, progress?.history);
    if (!isRecord(pin) || typeof pin.turn !== "string" || !commits || commits.length < 2) return;
    const bound = await readers(cwd, "claude");
    if (!bound.ok) return;
    const fresh = await bound.value.read();
    if (!fresh.ok) return;
    const { main, record: board } = entryTips(fresh.value);
    const history = { main, board, commits, ...(progress?.history && { progress: progress.history }) };
    const destination = { originKey: op.confirmation.originKey, branch: target.branch,
      docs: target.docs === "main" ? target.defaultBranch : target.branch,
      release: true, endRegistration: receipt.registration.kind === "registered" } as const;
    scope = { ...commonScope, path, note, action, noteTurn: pin.turn, destination, history };
    if (sender.protection === "retry") {
      const marker = file + ".handoff";
      const prior = parseJson(readEntry(marker) ?? "");
      if (!isRecord(prior) || !isRecord(prior.claude) || typeof prior.claude.turn !== "string") return;
      const claude = attempt(scope, prior.claude.turn);
      const text = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head, plan, claude });
      const local = fresh.value.documents.find(row => row.claim.spec === spec && row.claim.phase === phase);
      const remote = fresh.value.remoteDocuments?.find(row => row.document.claim.spec === spec && row.document.claim.phase === phase);
      const expected = { local, remote, originKey: op.confirmation.originKey };
      if (!local || !remote || !proof.proof.matchesClaim(expected)) return;
      const operation = { spec, phase, head, defaultBranch: target.defaultBranch, docs: target.docs, plan, note, expected };
      const rejected = target.docs === "branch" && hasRejection(common, file);
      if (rejected && (receipt.registration.kind !== "skipped" || receipt.registration.reason !== "branch")) return;
      retry = claudeFileRetry(git, common, marker, text, operation, history, target.head,
        rejected ? { generation, attempt: claude } : undefined);
      if (!retry) return;
      scope.retry = { ...claude, fingerprint: retry.fingerprint, ...(rejected && { rejected: true }) };
    }
  }
  const decision = await approve(scope);
  if (!decision) return;
  return { scope, pickup: decision.stageB.pickup, turn: decision.turn, readers, handoff, held, progress, retry };
}

export function runClaudePairedHandoff(input: Input, authority: ClaudeHandoffAuthority, deps?: ClaudePairedDeps) {
  return send(input, { kind: "init", authority }, deps);
}

export function runActiveClaudeHandoff(input: Input, authority: ActiveHandoffAuthority, deps?: ClaudePairedDeps, protection?: Protection) {
  return send(input, { kind: "active", authority, protection }, deps);
}

async function send(input: Input, sender: Sender, deps?: ClaudePairedDeps) {
  try {
    const bound = await bind(structuredClone(input), sender, deps);
    if (!bound) return stale;
    if (bound.joined) return await bound.joined();
    const { scope, pickup, turn, readers, handoff, held, progress } = bound;
    const { roots, op, marker, before, git, file, proof, editDeps, unchanged } = held;
    if ((readEntry(file + ".handoff") !== undefined) !== !!bound.retry) return interrupted;
    if (scope.action === "handoff") {
      const work = scope.history.commits.at(-2)?.sha;
      if (!work || notePin(scope, pickup, work, scope.noteTurn, sender.kind) !== before) return stale;
      if (!sender.protection) return await runSharedHandoff({ ...handoff, ...roots }, undefined, readers, scope.history);
      const original = attempt(scope, scope.retry?.turn ?? turn);
      const permit = bound.retry?.permit(turn, held.ports.current);
      const rejected = !permit && held.target.docs === "branch"
        ? recordClaudeRejection(held.common, file, original) : undefined;
      return await withNativePublication(original.digest,
        () => runSharedHandoff({ ...handoff, ...roots }, undefined, readers, scope.history, permit, original), rejected);
    }
    const edit = fileHandoffNote(scope.note);
    const text = notePin(scope, pickup, scope.head, turn, sender.kind);
    const native = await readers(roots.cwd, "claude");
    if (!native.ok) return stale;
    const entry = progress ? progress.authorize(proof.proof) : proof.proof;
    const current = () => unchanged() && (progress ? progress.valid() : readEntry(file + ".ticks") === undefined);
    return await withManagedEdit(roots.cwd, op, entry, { ...editDeps, read: native.value.read }, current, context => {
      if (context.phase !== op.target.phase || context.folder.name !== op.target.spec || readEntry(marker) !== undefined
        || readEntry(file + ".handoff") !== undefined || hasUncommittedChanges(roots.cwd, systemRunner)
        || !isDeepStrictEqual(git.out(["rev-parse", "HEAD"]), { ok: true, value: scope.head })) return stale;
      const wrote = edit(context);
      return wrote.ok && createExclusive(marker, text, crypto.randomUUID()) ? wrote : interrupted;
    }, progress && (phase => progress.complete && phase.pointer === progress.pointer && progress.valid()));
  } catch { return interrupted; }
}
