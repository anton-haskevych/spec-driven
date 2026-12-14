import { lstatSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent } from "../../claims/atomic-file";
import { claimOriginKey } from "../../claims/managed-store";
import { pendingBoardChange } from "../../close/board";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import type { Pickup, PickupConfirmation } from "../../commands/managed-pickup";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { samePhase } from "../../core/phase-title";
import type { Result } from "../../core/result";
import { specDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { openQuestionOn } from "../../questions/on-phase";
import type { RecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sessionKey } from "../identity";
import type { SessionRef } from "../sessions";
import { activeOrientation } from "./managed-target-native";

export type EntryOperation = { shared: true; generation: string; target: PickupTarget; orientationTurn?: string } & (
  | { action: "resume" | "execute"; confirmed?: never; confirmation?: never }
  | { action: "confirm"; confirmed: true; confirmation: PickupConfirmation }
);

export function validOperation(op: EntryOperation): boolean {
  if (op.shared !== true || !op.generation || !op.target) return false;
  const turn = op.orientationTurn;
  if (turn !== undefined && (op.action === "execute" || typeof turn !== "string" || !turn || turn !== turn.trim())) return false;
  if (op.action === "confirm") return op.confirmed === true && !!op.confirmation;
  return (op.action === "resume" || op.action === "execute") && op.confirmed === undefined && op.confirmation === undefined;
}

export interface Intent {
  file: string;
  text: string;
}

export function entryFile(git: Git, own: SessionRef, target: Pick<PickupTarget, "spec" | "phase">): Result<string> {
  const key = JSON.stringify([sessionKey(own), target.spec, target.phase]);
  return stateDir(git, "entry-" + Bun.CryptoHasher.hash("sha256", key, "hex") + ".json");
}

export function successFile(file: string): string {
  return file + ".success";
}

export function readEntry(file: string): string | undefined {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw Error("unsafe entry receipt");
  return readIfPresent(file);
}

export function pendingIntent(intent: Intent): boolean {
  return readEntry(intent.file) === intent.text;
}

function priorAttempt(dir: string, target: PickupTarget): boolean {
  return readdirSync(dir).some((name) => {
    if (!/^entry-.*\.json$/.test(name)) return false;
    const saved = parseJson(readEntry(join(dir, name)) ?? "");
    if (!isRecord(saved) || saved.schema !== 1 || !isRecord(saved.target)) return true;
    const { spec, phase } = saved.target;
    if (typeof spec !== "string" || typeof phase !== "string") return true;
    return saved.stage !== "orientation" && spec === target.spec && samePhase(phase, target.phase);
  });
}

export function checkEntryBoard(git: Git, spec: string, view?: RecordView): Result<true> {
  const pending = pendingBoardChange(git, spec, view);
  if (!pending.ok) return pending;
  if (pending.value) return { ok: false, reason: "board change #" + pending.value.n + " is " + pending.value.state };
  return { ok: true, value: true };
}

export function rememberEntry(
  cwd: string, op: EntryOperation, pickup: Pickup, deps: OwnershipDeps, view?: RecordView,
): Promise<Result<Intent>> {
  return withWorkspaceLease<Intent>(cwd, deps.runner, async (verify) => {
    const writer = deps.verifyWriter(verify);
    if (!writer.ok) return writer;
    const { own, holder } = deps;
    const { generation, target, action, confirmation } = op;
    const git = gitAt(cwd, deps.runner);
    const path = entryFile(git, own, target);
    if (!path.ok) return path;
    const file = path.value;
    if (target.fresh && priorAttempt(dirname(file), target))
      return { ok: false, reason: "earlier entry attempt unresolved, reconcile before starting this phase" };
    if (lstatSync(successFile(file), { throwIfNoEntry: false }))
      return { ok: false, reason: "prior entry receipt exists, reconcile before proceeding" };
    const previous = readEntry(file);
    const saved = previous === undefined ? undefined : parseJson(previous);
    const identity = { schema: 1, own, holder, cwd, generation, target,
      ...(op.orientationTurn !== undefined ? { orientationTurn: op.orientationTurn } : {}) };
    if (previous !== undefined && (!isRecord(saved) || saved.schema !== 1 || saved.stage !== "orientation"
      || !isDeepStrictEqual(saved.own, own) || !isRecord(saved.target)
      || saved.target.spec !== target.spec || saved.target.phase !== target.phase)) {
      return { ok: false, reason: "prior entry unresolved, reconcile this session's claim and registration before proceeding" };
    }
    if (action === "execute" && previous !== undefined)
      return { ok: false, reason: "this session started resume, repeat orientation and confirm before executing" };
    if (action === "confirm" && !isDeepStrictEqual(saved, { ...identity, stage: "orientation", confirmation }))
      return { ok: false, reason: "no matching resume intent, repeat orientation and confirm this phase" };
    const next = pickup.kind === "orientation" ? { stage: "orientation", confirmation: pickup.confirmation ?? null,
      ...(pickup.syncRequired && { syncPin: pickup.syncPin }) }
      : { stage: "claim", mode: pickup.mode, attempt: crypto.randomUUID() };
    const resume = confirmation && { main: confirmation.main, recordHead: confirmation.recordHead,
      plan: confirmation.plan, originKey: confirmation.originKey };
    let execute;
    if (action === "execute" && own.source.runtime === "codex") {
      const origin = claimOriginKey(git);
      const joined = view && readWritablePlan(view, target.spec);
      if (!origin.ok || !origin.value || (joined ? openQuestionOn(joined, target.phase)
        : view?.version(specDocPath(target.spec)) !== undefined))
        return { ok: false, reason: "verify the published plan, open questions and origin before executing" };
      execute = { plan: joined ? "joined" : "files", originKey: origin.value, recordHead: view?.tip.kind === "at" ? view.tip.sha : null };
    }
    const text = JSON.stringify({ ...identity, ...next, resume, execute });
    const inferred = activeOrientation();
    if (inferred && (!await inferred.current() || !deps.verifyWriter(verify).ok))
      return { ok: false, reason: "Phase selection changed before entry. Refresh the request." };
    const board = checkEntryBoard(git, target.spec, view);
    if (!board.ok) return board;
    if (!verify().ok || !changeIfUnchanged(file, previous, text))
      return { ok: false, reason: "entry receipt changed, reconcile this session before proceeding" };
    return { ok: true, value: { file, text } };
  });
}
