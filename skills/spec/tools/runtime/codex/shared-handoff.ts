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
import type { EditDeps } from "../managed-edit";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { runCycleEntry } from "./cycle-entry";
import { editProof } from "./entry-success";
import { managedReaders } from "./managed";
import { entryFile, readEntry, validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import type { SharedCycleRequest } from "./shared-cycle";
import { currentScope, type FileHistory } from "./shared-handoff-scope";

type Held = Omit<Extract<SharedCycleRequest, { action: "file-note" }>, "args" | "action">;
export type SharedHandoffRequest = Held & Pick<HandoffRequest, "head" | "plan"> & { action: "handoff" };
type Closed = Exclude<CloseVerdict, { kind: "blocked" }>;
interface Deps extends EditDeps { cycle: typeof runCycleEntry }

const invalid = { ok: false, reason: "verify the exact shared entry, claim and committed phase note before handoff" } as const;
const uncertain = { ok: false, reason: "preserve work and reconcile publication, ownership and registration before continuing" } as const;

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

async function prepare(input: SharedHandoffRequest, deps: Deps, history?: FileHistory): Promise<Result<HandoffRequest>> {
  const { cwd, target, generation, receipt, head, note, plan } = input;
  const { own, runner, installations, inspectCandidate } = deps;
  const { spec, phase, docs, defaultBranch } = target;
  if (!isDeepStrictEqual(input.expectedOwn, own)) return invalid;
  const git = gitAt(cwd, runner);
  const path = entryFile(git, own, target);
  if (!path.ok) return invalid;
  const op = entryOperation(input, parseJson(readEntry(path.value) ?? ""), deps);
  if (!op || !validOperation(op)) return invalid;
  const proof = editProof(cwd, op, receipt, deps);
  if (!proof?.current()) return invalid;
  const marker = path.value + ".handoff";
  if (readEntry(marker) !== undefined) return uncertain;
  return withWorkspaceLease<HandoffRequest>(cwd, runner, async (verifyLease) => {
    const verify = () => proof.current()
      ? verifyWriter({ projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease }, generation) : invalid;
    if (!verify().ok) return invalid;
    const fresh = await deps.read();
    if (!fresh.ok) return invalid;
    const preview = await previewClaim(cwd, { action: "release", spec, phase }, {
      ...deps, read: async () => fresh, verifyLease: verify,
    });
    if (!preview.ok || !proof.matchesClaim(preview.value)) return invalid;
    const request = { spec, phase, head, docs, defaultBranch, plan, note, expected: preview.value,
      ...(history && { approvedHeads: { branch: target.head, main: history.main, board: history.board } }) };
    if (!currentScope(git, cwd, target, proof, request, fresh.value, deps, history, receipt) || !verify().ok) return invalid;
    const text = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head, plan });
    if (!createExclusive(marker, text, crypto.randomUUID()) || !verifyLease().ok || !proof.current()) return uncertain;
    return { ok: true, value: request };
  });
}

async function installed(input: SharedHandoffRequest, readers: typeof managedReaders): Promise<Deps | undefined> {
  const pair = installedPair(input);
  if (!pair.ok) return;
  const native = await readers(input.cwd, input.runtime);
  if (!native.ok) return;
  return { ...native.value, runner: systemRunner, installations: pair.value, inspectCandidate,
    now: () => new Date().toISOString(), cycle: runCycleEntry };
}

export async function runSharedHandoff(input: SharedHandoffRequest, ports?: Deps, readers = managedReaders,
  approved?: FileHistory): Promise<Result<Closed>> {
  let attempted = false;
  try {
    const request = structuredClone(input);
    const history = structuredClone(approved);
    if (!exactRequest(request)) return invalid;
    const deps = ports ?? await installed(request, readers);
    if (!deps) return invalid;
    const prepared = await prepare(request, deps, history);
    if (!prepared.ok) return prepared === uncertain ? uncertain : invalid;
    const { cwd, runtime, claudeRoot, codexRoot, revision, generation, target } = request;
    attempted = true;
    const result = await deps.cycle({ cwd, runtime, claudeRoot, codexRoot, revision,
      operation: { action: "handoff", generation, request: prepared.value } }, readers);
    if (!result.ok || "recovery" in result || typeof result.value === "string") return uncertain;
    const { value } = result;
    if (value.kind === "main") return { ok: true, value: { kind: "main" } };
    if (value.kind === "pr" && value.branch === target.branch && Number.isSafeInteger(value.pr) && value.pr > 0)
      return { ok: true, value: { kind: "pr", branch: target.branch, pr: value.pr } };
    if (value.kind === "unopened" && value.branch === target.branch && value.opensAfter.length
      && value.opensAfter.every((phase) => typeof phase === "string" && phase.trim()))
      return { ok: true, value: { kind: "unopened", branch: target.branch, opensAfter: value.opensAfter } };
    return uncertain;
  } catch { return attempted ? uncertain : invalid; }
}
