import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { noteBody, noteFileText } from "../../core/handoff-note";
import { phaseInFlightFile } from "../../core/in-flight";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { cycleReaders } from "../codex/cycle-readers";
import { fileProgress } from "../codex/file-progress";
import { entryTips } from "../codex/managed-entry-claim";
import { readEntry } from "../codex/managed-entry-intent";
import { runSharedHandoff } from "../codex/shared-handoff";
import { fileCommits, type FileHistory } from "../codex/shared-handoff-scope";
import { fileHandoffNote, withManagedEdit } from "../managed-edit";
import { sendActiveJoined } from "./active-handoff-joined";
import { activeHandoffReaders } from "./active-handoff-readers";
import type { ClaudePairedDeps } from "./paired-entry";
import { runClaudeJoined, type JoinedApproval } from "./paired-joined";
import { bindClaudeStep, validClaudeDecision, type ActiveClaudeAuthority, type ClaudeAuthority, type ClaudeDecision,
  type ClaudeStepInput, type ClaudeStepScope, type Confirmed } from "./paired-progress-entry";

type Input = ClaudeStepInput & (
  | { action: "file-note"; note: string }
  | { action: "handoff" }
  | { action: "publish" | "reconcile"; note: string }
);
type Scope = ClaudeStepScope & { path: string; note: string } & (
  | { action: "file-note" }
  | JoinedApproval
  | { action: "handoff"; history: FileHistory; noteTurn: string; destination: {
      originKey: string; branch: string; docs: string; release: true; endRegistration: boolean;
    } }
);
export type ClaudeHandoffAuthority = ClaudeAuthority<Scope>;
export type ActiveHandoffAuthority = ActiveClaudeAuthority<Scope>;
type Sender = { kind: "init"; authority: ClaudeHandoffAuthority } | { kind: "active"; authority: ActiveHandoffAuthority };

const stale = { ok: false, reason: "Verify the Claude pickup, work commit, guarded note and exact handoff approval." } as const;
const interrupted = { ok: false, reason: "Preserve work and reconcile publication, claim and registration before retrying." } as const;

export function validClaudeHandoff(scope: Scope, decision: ClaudeDecision<Scope>) {
  return validClaudeDecision(scope, decision, scope.action === "handoff" ? [scope.noteTurn] : []);
}

function notePin(scope: Scope, pickup: Confirmed, work: string, turn: string, source: Sender["kind"]) {
  // Active entry IDs are fresh per invocation. Both invocations independently match
  // the same confirmed process and installation, including its marketplace scope.
  const { selectionId, ...caller } = scope.caller;
  const selection = source === "active" ? [caller, pickup.scope.codex] : scope.selectionId;
  const binding = [scope.receipt.binding, scope.receipt.nonce, scope.orientation, selection,
    pickup.completed, pickup.turn, pickup.scope.receipt.selectionId, pickup.scope.request, pickup.scope.packDigest,
    work, turn, scope.path, scope.note];
  return JSON.stringify({ turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify(binding), "hex") });
}

async function bind(input: Input, sender: Sender, deps?: ClaudePairedDeps) {
  const { cwd, generation, request, receipt, action } = input;
  const joined = action === "publish" || action === "reconcile";
  const body = action !== "handoff" && typeof input.note === "string" && noteBody(input.note);
  if ((!joined && action !== "handoff" && action !== "file-note")
    || (action !== "handoff" && !body) || (joined && (input.note !== body || receipt.registration.kind !== "registered"))
    || !isDeepStrictEqual(input, { cwd, generation, request, receipt, action, ...(action !== "handoff" && { note: input.note }) })) return;
  const held = await bindClaudeStep(input, "handoff", sender.authority, validClaudeHandoff, deps, sender.kind);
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
    if (sender.kind === "active") return { joined: () => sendActiveJoined(held, action, input.note, deps) };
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
  const committed = git.run(["--no-replace-objects", "show", head + ":" + path]);
  if (committed.code || hasUncommittedChanges(cwd, systemRunner)) return;
  const note = action === "file-note" ? noteFileText(input.note, committed.stdout, phase) : committed.stdout;
  if (!note || !noteBody(note) || (action === "file-note" && note === committed.stdout)) return;
  const handoff = { ...baseRequest, plan, action: "handoff", head, receipt, note } as const;
  const installed = { ...baseRequest, executionPath: claudeRoot, receipt, note };
  const step = action === "file-note" ? { ...installed, action, args: [request] } : { ...handoff, executionPath: claudeRoot };
  const readers = sender.kind === "active" ? activeHandoffReaders(held, action === "handoff")
    : cycleReaders({ request: step, selection, holder, common }, ports);
  let scope: Scope;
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
  }
  const decision = await approve(scope);
  if (!decision) return;
  return { scope, pickup: decision.stageB.pickup, turn: decision.turn, readers, handoff, held, progress };
}

export function runClaudePairedHandoff(input: Input, authority: ClaudeHandoffAuthority, deps?: ClaudePairedDeps) {
  return send(input, { kind: "init", authority }, deps);
}

export function runActiveClaudeHandoff(input: Input, authority: ActiveHandoffAuthority, deps?: ClaudePairedDeps) {
  return send(input, { kind: "active", authority }, deps);
}

async function send(input: Input, sender: Sender, deps?: ClaudePairedDeps) {
  try {
    const bound = await bind(structuredClone(input), sender, deps);
    if (!bound) return stale;
    if (bound.joined) return await bound.joined();
    const { scope, pickup, turn, readers, handoff, held, progress } = bound;
    const { roots, op, marker, before, git, file, proof, editDeps, unchanged } = held;
    if (readEntry(file + ".handoff") !== undefined) return interrupted;
    if (scope.action === "handoff") {
      const work = scope.history.commits.at(-2)?.sha;
      if (!work || notePin(scope, pickup, work, scope.noteTurn, sender.kind) !== before) return stale;
      return await runSharedHandoff({ ...handoff, ...roots }, undefined, readers, scope.history);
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
