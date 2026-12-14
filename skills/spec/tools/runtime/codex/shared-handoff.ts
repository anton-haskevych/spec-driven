import { AsyncLocalStorage } from "node:async_hooks";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { previewClaim } from "../../claims/managed";
import { validClaimSha } from "../../claims/remote-documents";
import type { CloseVerdict } from "../../close/verdict";
import type { HandoffRequest } from "../../commands/managed-handoff";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { ActiveReaderStage } from "../claude/active-handoff-readers";
import type { EditDeps } from "../managed-edit";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { runCycleEntry } from "./cycle-entry";
import { editProof } from "./entry-success";
import { managedReaders } from "./managed";
import { entryFile, readEntry, validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { consumeRetry, type ClaudeAttempt, type RetryPermit } from "./pre-send-recovery";
import type { SharedCycleRequest } from "./shared-cycle";
import { currentScope, type FileHistory } from "./shared-handoff-scope";

type Held = Omit<Extract<SharedCycleRequest, { action: "file-note" }>, "args" | "action">;
export type SharedHandoffRequest = Held & Pick<HandoffRequest, "head" | "plan"> & { action: "handoff" };
type Closed = Exclude<CloseVerdict, { kind: "blocked" }>;
interface Deps extends EditDeps { cycle: typeof runCycleEntry }

const invalid = { ok: false, reason: "verify the exact shared entry, claim and committed phase note before handoff" } as const;
const uncertain = { ok: false, reason: "preserve work and reconcile publication, ownership and registration before continuing" } as const;

export type HandoffStage =
  | "clone" | "request" | "installed-pair" | "native-readers" | "owner" | "claude-attempt"
  | "joined-docs" | "joined-board" | "joined-commits" | "retry-runtime"
  | "entry-path" | "entry-operation" | "entry-validity" | "receipt" | "entry-current" | "marker-state"
  | "workspace-lease" | "writer-before" | "board-read" | "claim-preview" | "claim-match" | "current-scope"
  | "writer-after" | "retry-permit" | "reserve-marker" | "lease-current" | "proof-current" | "lease-release"
  | "cycle" | "cycle-recovery" | "cycle-value" | "verdict";

export type HandoffRefusal = { stage: HandoffStage; reader?: ActiveReaderStage; threw?: true };
const diagnostics = new AsyncLocalStorage<Partial<HandoffRefusal>>();

// The private driver spans several adapters. Keep diagnostics per invocation and out of ordinary results.
export async function withSharedHandoffEvidence<T extends { ok: boolean }>(run: () => Promise<T>) {
  const evidence: Partial<HandoffRefusal> = {};
  const result = await diagnostics.run(evidence, run);
  const refusal: HandoffRefusal | undefined = !result.ok && evidence.stage
    ? { ...evidence, stage: evidence.stage } : undefined;
  return { result, refusal };
}

function checking(stage: HandoffStage) {
  const evidence = diagnostics.getStore();
  if (evidence) evidence.stage = stage;
}

export function tracingSharedHandoff() {
  return !!diagnostics.getStore()?.stage;
}

export function readerRefused(reader: ActiveReaderStage) {
  const evidence = diagnostics.getStore();
  if (evidence?.stage) evidence.reader ??= reader;
  return undefined;
}

type EntryInput = Pick<SharedHandoffRequest, "cwd" | "generation" | "shared" | "target" | "runtime" | "plan">;
export function entryOperation(input: EntryInput | SharedHandoffRequest, saved: unknown, deps: Pick<EditDeps, "own" | "holder">): EntryOperation | undefined {
  const { cwd, generation, shared, target } = input;
  const { own, holder } = deps;
  if (!isRecord(saved) || saved.schema !== 1 || saved.stage !== "claim" || saved.cwd !== cwd
    || saved.generation !== generation || !isDeepStrictEqual(saved.own, own)
    || !isDeepStrictEqual(saved.holder, holder) || !isDeepStrictEqual(saved.target, target)) return;
  const { resume, orientationTurn } = saved;
  if (saved.mode === "execute" && resume === undefined && orientationTurn === undefined)
    return { action: "execute", shared, generation, target };
  if (saved.mode !== "resume" || !isRecord(resume) || resume.plan !== input.plan.kind) return;
  const { main, recordHead, originKey } = resume;
  const plan = input.plan.kind;
  if (typeof main !== "string" || typeof originKey !== "string" || (recordHead !== null && typeof recordHead !== "string")
    || (input.runtime === "codex" ? typeof orientationTurn !== "string" : orientationTurn !== undefined)) return;
  const confirmation = { ...target, main, recordHead, plan, originKey, cwd, own, holder };
  return { action: "confirm", confirmed: true, confirmation, shared, generation, target,
    ...(typeof orientationTurn === "string" && { orientationTurn }) };
}

function exactRequest(input: SharedHandoffRequest): boolean {
  const { cwd, runtime, codexRoot, claudeRoot, revision, expectedOwn, action, generation, shared, target, receipt, head, note, plan } = input;
  return shared === true && action === "handoff" && expectedOwn.source.runtime === runtime &&
    (runtime === "claude" || runtime === "codex") && receipt.schema === 1 && typeof head === "string" && validClaimSha(head)
    && typeof note === "string" && !!noteBody(note)
    && (isDeepStrictEqual(plan, { kind: "files" }) || (plan.kind === "joined" && typeof plan.recordHead === "string"
      && validClaimSha(plan.recordHead) && isDeepStrictEqual(plan, { kind: "joined", recordHead: plan.recordHead })))
    && isDeepStrictEqual(input, { cwd, runtime, codexRoot, claudeRoot, revision, expectedOwn, action, generation,
      shared, target, receipt, head, note, plan });
}

async function prepare(input: SharedHandoffRequest, deps: Deps, history?: FileHistory, retry?: RetryPermit,
  claude?: ClaudeAttempt): Promise<Result<HandoffRequest>> {
  const { cwd, target, generation, receipt, head, note, plan } = input;
  const { own, runner, installations, inspectCandidate } = deps;
  const { spec, phase, docs, defaultBranch } = target;
  checking("owner");
  if (!isDeepStrictEqual(input.expectedOwn, own)) return invalid;
  if (claude) {
    checking("claude-attempt");
    if (input.runtime !== "claude" || !history) return invalid;
    if (plan.kind === "joined") {
      checking("joined-docs");
      if (docs !== "main") return invalid;
      checking("joined-board");
      if (plan.recordHead !== history.board) return invalid;
      checking("joined-commits");
      if (!history.commits.length) return invalid;
    }
  }
  checking("retry-runtime");
  if (retry && (input.runtime === "claude") !== !!claude) return invalid;
  checking("entry-path");
  const git = gitAt(cwd, runner);
  const path = entryFile(git, own, target);
  if (!path.ok) return invalid;
  checking("entry-operation");
  const op = entryOperation(input, parseJson(readEntry(path.value) ?? ""), deps);
  if (!op) return invalid;
  checking("entry-validity");
  if (!validOperation(op)) return invalid;
  checking("receipt");
  const proof = editProof(cwd, op, receipt, deps);
  if (!proof) return invalid;
  checking("entry-current");
  if (!proof.current()) return invalid;
  checking("marker-state");
  const marker = path.value + ".handoff";
  if ((readEntry(marker) !== undefined) !== !!retry) return uncertain;
  checking("workspace-lease");
  return withWorkspaceLease<HandoffRequest>(cwd, runner, async (verifyLease) => {
    const verify = () => proof.current()
      ? verifyWriter({ projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease }, generation) : invalid;
    checking("writer-before");
    if (!verify().ok) return invalid;
    checking("board-read");
    const fresh = await deps.read();
    if (!fresh.ok) return invalid;
    checking("claim-preview");
    const preview = await previewClaim(cwd, { action: "release", spec, phase }, {
      ...deps, read: async () => fresh, verifyLease: verify,
    });
    if (!preview.ok) return invalid;
    checking("claim-match");
    if (!proof.matchesClaim(preview.value)) return invalid;
    const request = { spec, phase, head, docs, defaultBranch, plan, note, expected: preview.value,
      ...(history && { approvedHeads: { branch: history.published ?? target.head, main: history.main, board: history.board } }) };
    checking("current-scope");
    if (!currentScope(git, cwd, target, proof, request, fresh.value, deps, history, receipt)) return invalid;
    checking("writer-after");
    if (!verify().ok) return invalid;
    checking(retry ? "retry-permit" : "reserve-marker");
    const text = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head, plan, claude });
    const reserved = retry ? await consumeRetry(retry, marker, text, request) : createExclusive(marker, text, crypto.randomUUID());
    if (!reserved) return uncertain;
    checking("lease-current");
    if (!verifyLease().ok) return uncertain;
    checking("proof-current");
    if (!proof.current()) return uncertain;
    checking("lease-release");
    return { ok: true, value: request };
  });
}

async function installed(input: SharedHandoffRequest, readers: typeof managedReaders): Promise<Deps | undefined> {
  checking("installed-pair");
  const pair = installedPair(input);
  if (!pair.ok) return;
  checking("native-readers");
  const native = await readers(input.cwd, input.runtime);
  if (!native.ok) return;
  return { ...native.value, runner: systemRunner, installations: pair.value, inspectCandidate,
    now: () => new Date().toISOString(), cycle: runCycleEntry };
}

export async function runSharedHandoff(input: SharedHandoffRequest, ports?: Deps, readers = managedReaders,
  approved?: FileHistory, retry?: RetryPermit, claude?: ClaudeAttempt): Promise<Result<Closed>> {
  let attempted = false;
  try {
    checking("clone");
    const request = structuredClone(input);
    const history = structuredClone(approved);
    checking("request");
    if (!exactRequest(request)) return invalid;
    const deps = ports ?? await installed(request, readers);
    if (!deps) return invalid;
    const prepared = await prepare(request, deps, history, retry, claude);
    if (!prepared.ok) return prepared === uncertain ? uncertain : invalid;
    const { cwd, runtime, claudeRoot, codexRoot, revision, generation, target } = request;
    checking("cycle");
    attempted = true;
    const result = await deps.cycle({ cwd, runtime, claudeRoot, codexRoot, revision,
      operation: { action: "handoff", generation, request: prepared.value } }, readers);
    if (!result.ok) return uncertain;
    checking("cycle-recovery");
    if ("recovery" in result) return uncertain;
    checking("cycle-value");
    if (typeof result.value === "string") return uncertain;
    checking("verdict");
    const { value } = result;
    if (value.kind === "main") return { ok: true, value: { kind: "main" } };
    if (value.kind === "pr" && value.branch === target.branch && Number.isSafeInteger(value.pr) && value.pr > 0)
      return { ok: true, value: { kind: "pr", branch: target.branch, pr: value.pr } };
    if (value.kind === "unopened" && value.branch === target.branch && value.opensAfter.length
      && value.opensAfter.every((phase) => typeof phase === "string" && phase.trim()))
      return { ok: true, value: { kind: "unopened", branch: target.branch, opensAfter: value.opensAfter } };
    return uncertain;
  } catch {
    const evidence = diagnostics.getStore();
    if (evidence) evidence.threw = true;
    return attempted ? uncertain : invalid;
  }
}
