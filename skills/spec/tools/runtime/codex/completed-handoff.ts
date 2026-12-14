import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { decodeClaimRecord } from "../../claims/document";
import { sameMessage } from "../../claims/managed-store";
import { claimRef } from "../../claims/remote-payload";
import { archivedPredecessor, recordedHandoff } from "../../commands/handoff-intent";
import { isPhaseId } from "../../context/request";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { NETWORK } from "../../core/remote-push";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { specDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { NOTES_LAYOUT, RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../../sessions/session-doc";
import type { HandoffGroup, HandoffHistory } from "../handoff-history";
import { sameSource } from "../identity";
import { editRegistration, type Registration } from "../managed-edit-checks";
import type { ReleaseScope } from "../native-claim-archive";
import type { WriterInstallation } from "../writer-contract";
import { readAdvertisedBoard } from "../writer-state";
import { priorClaudeFile } from "./completed-claude-file";
import { completedFiles } from "./completed-files";
import { originalProof } from "./entry-recovery";
import { previousTurn } from "./installed-cycle";
import { entryFile, readEntry, validOperation } from "./managed-entry-intent";
import { entryOperation } from "./shared-handoff";

type Scope = ReleaseScope & { runner: Runner; previous: WriterInstallation[] };
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function released(scope: Scope, history: HandoffGroup, prior = false) {
  const { cwd, common, operation: { generation }, holder, runner, originKey } = scope;
  const row = parseJson(history.text);
  if (!isRecord(row) || !isRecord(row.request) || !isRecord(row.request.expected) || !isRecord(row.request.expected.local)) return;
  const local = decodeClaimRecord(row.request.expected.local.record);
  if (!local.ok) return;
  const { ref: own, spec, phase, branch } = local.value.claim;
  const source = history.claude ? CLAUDE_CODE_SOURCE : LOCAL_CODEX;
  if (!sameSource(own.source, source) || !branch || !SPEC_NAME.test(spec) || !isPhaseId(phase)) return;
  const actor = { own, holder, runner };
  if (typeof row.request.head !== "string" || (prior && !history.claude)) return;
  const confirmed = prior ? archivedPredecessor(cwd, { generation, spec, phase }, actor, row.request.head)
    : recordedHandoff(cwd, { generation, spec, phase }, actor);
  const dir = stateDirIn(common);
  if (!confirmed || confirmed.file !== join(dir, "handoff-intents", history.intent) || confirmed.text !== history.text) return;
  const { request, main, board } = confirmed.receipt.value;
  const { expected, approvedHeads, plan, head, docs, defaultBranch, note } = request;
  if (prior && (plan.kind !== "files" || docs !== "main" || !board)) return;
  if (history.claude && !prior) {
    const files = plan.kind === "files";
    if (files !== !!history.noteTurn || history.noteTurn === own.id || !("action" in scope.operation)
      || scope.operation.action !== (files ? "rebind" : "rollback")) return;
  }
  if (!note || !approvedHeads || !fullCommit(approvedHeads.main) || approvedHeads.board !== board || !fullCommit(approvedHeads.branch)
    || originKey !== expected.originKey || !expected.remote || history.release !== "release-" + digest(request) + ".json") return;
  if (plan.kind === "joined" && (docs !== "main" || !board || plan.recordHead !== board || approvedHeads.main !== main || history.ticks))
    return;
  const record = parseJson(readEntry(join(dir, history.release)) ?? "");
  if (!isRecord(record) || record.mirror !== digest(local.value.record)) return;
  const target = { spec, phase, branch, head: approvedHeads.branch, defaultBranch, docs } as const;
  return { target, actor, request, plan, note, board, main, head, remote: expected.remote, approvedMain: approvedHeads.main };
}

type Released = NonNullable<ReturnType<typeof released>>;

function original(scope: Scope, history: HandoffGroup, release: Released, prior = false) {
  const { cwd, common, operation: { generation }, previous, revision } = scope;
  const { actor, plan, request, head } = release;
  const { own, holder, runner } = actor;
  const path = entryFile(gitAt(cwd, runner), own, release.target);
  if (!path.ok || path.value !== history.entry) return;
  const file = path.value;
  const saved = parseJson(readEntry(file) ?? "");
  if (!isRecord(saved) || !isRecord(saved.target)) return;
  const target = { ...release.target, ...(saved.target.fresh === true && { fresh: true as const }) };
  if (target.fresh && plan.kind !== "files") return;
  const op = entryOperation({ cwd, generation, target, plan, runtime: own.source.runtime, shared: true }, saved, actor);
  if (!op || !validOperation(op) || op.action === "resume") return;
  if (op.action === "confirm" && op.confirmation.originKey !== scope.originKey) return;
  const entry = originalProof(cwd, op, actor);
  if (!entry?.current() || !entry.proof.matchesClaim(request.expected)) return;
  const { receipt } = entry;
  const { nonce, binding } = receipt;
  const [claude, codex] = previous;
  if (!claude || !codex || !sameSource(claude.source, CLAUDE_CODE_SOURCE) || !sameSource(codex.source, LOCAL_CODEX)) return;
  if (prior && history.claude && plan.kind === "files") return { entry, target, op };
  if (readEntry(file + ".handoff") !== JSON.stringify({ schema: 1, binding, nonce, head, plan })) return;
  if (history.claude) {
    // Only the sender has the inputs to the orientation and note digests.
    if (op.action !== "confirm" || target.fresh || !fullCommit(op.confirmation.main)
      || !/^[a-f0-9]{64}$/.test(readEntry(file + ".claude") ?? "")) return;
    const { recordHead } = op.confirmation;
    if (recordHead !== null && !fullCommit(recordHead)) return;
    if (plan.kind === "joined" && (!recordHead || receipt.registration.kind !== "registered")) return;
    return { entry, target, op };
  }
  const selected = readEntry(file + ".installed");
  const marker = parseJson(selected ?? "");
  if (!isRecord(marker) || typeof marker.turn !== "string" || op.orientationTurn === marker.turn) return;
  const selection = { runtime: "codex", own, cwd, revision, selectionId: marker.turn,
    claudeRoot: claude.candidate.root, codexRoot: codex.candidate.root } as const;
  const step = { action: "handoff", generation, target, receipt } as const;
  if (previousTurn({ selection, common, holder, request: step }, file, selected) !== marker.turn) return;
  return { entry, target, op };
}

function publication(git: Git, release: Released, registration: Registration) {
  const { target, main, board, head, remote, actor } = release;
  const { spec, phase, branch, defaultBranch } = target;
  const feature = "refs/heads/" + branch;
  const refs = git.run(["ls-remote", "--symref", "origin", "HEAD", feature, RECORD_REF, claimRef(spec, phase)], NETWORK);
  const lines = refs.stdout.split("\n");
  const tip = lines.find(line => line.endsWith("\t" + RECORD_REF))?.split("\t")[0];
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD", head + "\t" + feature];
  if (tip) expected.push(tip + "\t" + RECORD_REF);
  if (refs.code || refs.stderr || lines.pop() !== "" || !isDeepStrictEqual(lines.sort(), expected.sort())
    || !sameMessage(git, remote.sha, remote.document.record)
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", target.head, head]).ok) return;
  if (!tip) return registration.kind === "skipped" && board === null ? null : undefined;
  if (!board || !fullCommit(tip)) return;
  const session = sessionDocPath(actor.own);
  const current = readAdvertisedBoard(git, tip);
  if (!current.ok || current.value.version(session) !== undefined) return;
  if (registration.kind === "skipped") return tip === board ? tip : undefined;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
  const change = git.out(["--no-replace-objects", "diff", "--no-renames", "--name-status", board, tip]);
  if (parent.ok && parent.value === board && change.ok && change.value === "D\t" + session) return tip;
}

export function completedHandoff(scope: Scope, history: HandoffHistory) {
  const release = released(scope, history);
  if (!release) return;
  const originalEntry = original(scope, history, release);
  if (!originalEntry) return;
  const { entry, target } = originalEntry;
  const { registration } = entry.receipt;
  const git = gitAt(scope.cwd, scope.runner);
  const tip = publication(git, release, registration);
  if (tip === undefined) return;
  const { actor: { own, holder }, board, note, head, main, approvedMain } = release;
  const records = gitRecordPort({ ...git, run: (args, opts) => git.run(["--no-replace-objects", ...args], opts) });
  if (history.prior) {
    const prior = released(scope, history.prior, true);
    const earlier = prior && original(scope, history.prior, prior, true);
    if (!prior || !earlier || !records || !prior.board || !board || release.plan.kind !== "files"
      || earlier.op.action !== "confirm" || originalEntry.op.action !== "confirm" || !sameMessage(git, prior.remote.sha, prior.remote.document.record)) return;
    const registered = openRecordView(records, { kind: "at", sha: prior.board });
    if (!registered.ok || registered.value.version(specDocPath(target.spec)) !== undefined
      || !editRegistration(git, scope.cwd, prior.target, prior.actor.own, holder, earlier.entry.receipt.registration, registered.value)
      || !priorClaudeFile(git, scope, history.prior.entry, { ...prior, board: prior.board, entry: earlier.entry, confirmation: earlier.op.confirmation },
        { ...release, board, entry, confirmation: originalEntry.op.confirmation })) return;
  }
  const before = records && openRecordView(records, board ? { kind: "at", sha: board } : { kind: "absent" });
  if (!before?.ok || !editRegistration(git, scope.cwd, target, own, holder, registration, before.value)) return;
  if (release.plan.kind === "files") {
    if (before.value.version(specDocPath(target.spec)) !== undefined) return;
    const verified = completedFiles(git, scope.cwd, history, { target, entry, note, head, main, approvedMain });
    return verified && history.intact() ? tip : undefined;
  }
  if (registration.kind !== "registered") return;
  const plan = readWritablePlan(before.value, target.spec);
  const handoff = plan?.phases.find(row => row.id === target.phase)?.handoff;
  if (plan && plan.spec.layout >= NOTES_LAYOUT && handoff?.note === note
    && isDeepStrictEqual(handoff.actor, { ref: own, host: holder.host }) && history.intact()) return tip;
}
