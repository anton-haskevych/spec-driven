import { completeHandoff } from "./phase-handoff";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { CloseVerdict } from "../../close/verdict";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { listOutbox, outboxDir } from "../../record/outbox";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { installerCatalogs } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { entryFile, readEntry } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";
import { recoverNativeHandoff } from "./managed-handoff-recovery";
import { runNativeExecute } from "./native-execute";
import { pickupSource } from "./native-execute-entry";
import { confirmNativeHandoff, prepareNativeHandoff, writeNativeHandoffNote } from "./native-handoff";
import { confirmNativeJoinedHandoff, prepareNativeJoinedHandoff } from "./native-joined-handoff";
import { confirmNativePickup, prepareNativePickup } from "./native-pickup";
import { runNativeUpdate, validUpdate, type UpdateOutcome, type UpdateRequest } from "./native-update";
import { hasRejection } from "./pre-send-recovery";

type Target = { spec: string; phase: string };
type Plan = "files" | "joined";
export type ManagedInvocation = Target & (
  | { action: "resume" | "confirm-resume" | "execute"; note?: never }
  | { action: "note"; note: string }
  | { action: "handoff" | "confirm-handoff"; note?: string; resolution?: string }
  | (UpdateRequest & { note?: never })
);

type Outcome =
  | UpdateOutcome
  | { kind: "orientation"; pack: string; question: string }
  | { kind: "working"; pack: string; plan: Plan; selectedPhase?: string }
  | { kind: "reorient"; head: string; message: string }
  | { kind: "published"; head: string; main: string; board: string | null; message: string }
  | { kind: "note-question"; plan: "joined"; question: string }
  | { kind: "note-saved"; message: string }
  | { kind: "resolution"; plan: Plan; question: string }
  | { kind: "resolved-local"; path: string; commit: string; ref: string; message: string }
  | { kind: "publication"; plan: Plan; question: string }
  | { kind: "release-only"; plan: "files"; question: string }
  | { kind: "closed"; verdict: Exclude<CloseVerdict, { kind: "blocked" }> };
type Failure = { ok: false; status: "blocked" | "reconcile" | "pending-note"; reason: string };
type InvocationResult = { ok: true; value: Outcome } | Failure;

const blocked = (reason: string): Failure => ({ ok: false, status: "blocked", reason });
const reconcile = (reason: string): Failure => ({ ok: false, status: "reconcile", reason });
const invalid = blocked("Use an explicit spec and phase with the selected native skill. Do not pass approvals or receipts.");
const uncertain = reconcile("Keep the checkout intact. Verify the claim, registration and origin before another attempt.");

function valid(input: ManagedInvocation) {
  const { action, spec, phase, note } = input;
  if (typeof spec !== "string" || !SPEC_NAME.test(spec) || typeof phase !== "string"
    || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return false;
  if (action === "resume" || action === "confirm-resume" || action === "execute") return isDeepStrictEqual(input, { action, spec, phase });
  if (input.action === "update") return validUpdate(input);
  if (action !== "note" && action !== "handoff" && action !== "confirm-handoff") return false;
  if (action === "note" && typeof note !== "string") return false;
  if (note === undefined) return isDeepStrictEqual(input, { action, spec, phase });
  return typeof note === "string" && !!noteBody(note) && isDeepStrictEqual(input, { action, spec, phase, note });
}

function route({ spec, phase }: Target) {
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  if (!own.ok || process.env.CODEX_HOME) return;
  const cwd = realpathSync(process.cwd());
  const git = gitAt(cwd, systemRunner);
  const file = entryFile(git, own.value, { spec, phase });
  if (!file.ok) return;
  const saved = parseJson(readEntry(file.value) ?? "");
  if (!isRecord(saved) || saved.schema !== 1 || saved.stage !== "claim"
    || saved.cwd !== cwd || !isDeepStrictEqual(saved.own, own.value) || !isRecord(saved.target)
    || saved.target.spec !== spec || saved.target.phase !== phase) return;
  const plan = pickupSource(saved)?.plan.kind;
  if (!plan) return;
  const pending = () => {
    const common = gitCommonDir(git);
    if (!common.ok) return false;
    return listOutbox(outboxDir(common.value), [LOCAL_CODEX]).some(row => {
      if (!row.actor || !sameSession(row.actor.ref, own.value) || row.command !== "paired-progress" || !row.attempt
        || !isRecord(row.args) || !isRecord(row.args.operation)) return false;
      const op = row.args.operation;
      return op.action === "note" && op.spec === spec && op.phase === phase && op.generation === saved.generation;
    });
  };
  const common = gitCommonDir(git);
  const locked = !common.ok || existsSync(join(common.value, "spec-board/workspace.lock"));
  const attempted = readEntry(file.value + ".handoff") !== undefined;
  const branchOnly = saved.target.docs === "branch";
  const rejected = attempted && common.ok && hasRejection(common.value, file.value);
  return { plan, pending, attempted, locked, branchOnly, rejected } as const;
}

// The structured step API also serves staged controllers. Only a complete request spans the effects.
export async function runManagedInvocation(input: ManagedInvocation, readers?: RestartCatalogs,
  handoff: "staged" | "complete" = "staged"): Promise<InvocationResult> {
  try {
    const step = structuredClone(input);
    if (!step || !valid(step)) return invalid;
    const { action, spec, phase, note } = step;
    const catalogs = installerCatalogs(readers);
    if (action === "resume") {
      const result = await prepareNativePickup(spec, phase, catalogs);
      if (!result.ok) return blocked(result.reason);
      if (result.value.kind !== "orientation" || !("question" in result.value)) return invalid;
      const { pack, question } = result.value;
      return { ok: true, value: { kind: "orientation", pack, question } };
    }
    if (action === "confirm-resume" || action === "execute") {
      const result = action === "execute" ? await runNativeExecute(spec, phase, catalogs) : await confirmNativePickup(spec, phase, catalogs);
      if (!result.ok) return reconcile(result.reason);
      const { value } = result;
      if (value.kind === "reorient") return { ok: true, value: { kind: "reorient", head: value.target.head,
        message: "Sync completed. Stop here and repeat the explicit resume request for fresh orientation." } };
      const selectedPhase = "selectedPhase" in value ? value.selectedPhase : phase;
      const state = route({ spec, phase: selectedPhase });
      if (value.kind !== "ready" || !state || state.attempted) return uncertain;
      return { ok: true, value: { kind: "working", pack: value.pack, plan: state.plan, ...(activeOrientation() && { selectedPhase }) } };
    }
    const state = route(step);
    if (!state) return blocked("This session needs a verified pickup for the requested phase.");
    if (handoff === "complete" && step.action === "handoff" && note !== undefined) return completeHandoff(step, { catalogs });
    const joinedRetry = state.plan === "joined" && state.rejected && !state.locked && !state.branchOnly
      && note !== undefined && (action === "handoff" || action === "confirm-handoff");
    if (state.attempted && !joinedRetry) {
      if (state.plan !== "files" || note !== undefined) return uncertain;
      const releaseOnly = state.branchOnly && !state.rejected;
      if (action === "handoff" && !state.locked) {
        if (releaseOnly) {
          const release = await recoverNativeHandoff(spec, phase, catalogs, "branch", "question");
          if (!release.ok) return reconcile(release.reason);
          return release.value.kind === "release-only" ? { ok: true, value: release.value } : uncertain;
        }
        const retry = await prepareNativeHandoff(spec, phase, catalogs, true);
        return retry.ok ? { ok: true, value: { kind: "publication", plan: "files", question: retry.value } } : uncertain;
      }
      if (action !== "confirm-handoff" || (state.branchOnly && state.locked)) return uncertain;
      const recovered = state.locked || releaseOnly
        ? await recoverNativeHandoff(spec, phase, catalogs, state.branchOnly ? "branch" : "main")
        : await confirmNativeHandoff(spec, phase, catalogs, true);
      if (!recovered.ok) return reconcile(recovered.reason);
      const verdict = recovered.value;
      if (verdict.kind !== "main" && verdict.kind !== "pr" && verdict.kind !== "unopened") return uncertain;
      return { ok: true, value: { kind: "closed", verdict } };
    }
    const { plan } = state;
    if (step.action === "update") return runNativeUpdate(step, catalogs);
    if (action === "note") {
      if (plan !== "files") return blocked("Use the joined handoff with the exact board note.");
      const result = await writeNativeHandoffNote(spec, phase, note, catalogs);
      return result.ok ? { ok: true, value: { kind: "note-saved",
        message: "Local note saved. Commit only that note, then request handoff to review publication." } } : reconcile(result.reason);
    }
    if ((plan === "joined") !== (note !== undefined)) return blocked(plan === "joined"
      ? "Supply the exact joined note with both handoff steps." : "File handoff reads the separately committed note.");
    if (action === "handoff") {
      const result = note === undefined ? await prepareNativeHandoff(spec, phase, catalogs)
        : await prepareNativeJoinedHandoff(spec, phase, note, catalogs, joinedRetry);
      if (!result.ok) return blocked(result.reason);
      return typeof result.value === "string"
        ? { ok: true, value: { kind: "publication", plan, question: result.value } } : invalid;
    }
    const result = note === undefined ? await confirmNativeHandoff(spec, phase, catalogs)
      : await confirmNativeJoinedHandoff(spec, phase, note, catalogs, joinedRetry);
    if (!result.ok) {
      if (plan === "joined" && state.pending()) return { ok: false, status: "pending-note",
        reason: "Keep the claim. Request a fresh joined handoff with the same note to reconcile the board before release. Do not resend." };
      return reconcile(result.reason);
    }
    const verdict = result.value;
    if (typeof verdict === "string" || (verdict.kind !== "main" && verdict.kind !== "pr" && verdict.kind !== "unopened")) return uncertain;
    return { ok: true, value: { kind: "closed", verdict } };
  } catch { return uncertain; }
}
