import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import type { Reservation } from "../../claims/managed";
import { matchingMirror } from "../../claims/managed-owner";
import { claimOriginKey } from "../../claims/managed-store";
import { readClaimDocuments } from "../../claims/read-documents";
import { CLAIM_REFS, claimRef, sameHolder } from "../../claims/remote-payload";
import { claimsDir } from "../../claims/store";
import { managedBoard, type ManagedBoardDeps } from "../../commands/managed-board";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import { notesAbsent, type FreshNotes } from "../../commands/managed-pickup-fresh";
import { pickupPlan, type PickupTarget } from "../../commands/managed-pickup-plan";
import { gitAt, type Git } from "../../core/git";
import { recordPortsOf, type GitSeams } from "../../core/git-seams";
import { NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { RECORD_REF } from "../../record/layout";
import { recordViewOf } from "../../record/read";
import type { RecordView } from "../../record/view";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { hasUncommittedChanges, verifiedIndexForRemoval } from "../../trees/uncommitted";
import { sameSession } from "../identity";
import { checkEntryBoard, pendingIntent, type Intent } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";

export function entryTips(inputs: RuntimeBoardInputs) {
  const tip = recordViewOf(inputs.plans.record)?.tip;
  return { main: inputs.base.sha, record: tip?.kind === "at" ? tip.sha : null };
}

export interface Attempt {
  cwd: string;
  target: PickupTarget;
  tips: ReturnType<typeof entryTips>;
  view?: RecordView;
  notes?: FreshNotes;
  intent: Intent;
  claims: OwnershipDeps;
}

const changed = { ok: false, reason: "entry evidence changed, reconcile this session and its claim before editing" } as const;

function unchanged(attempt: Attempt): boolean {
  return pendingIntent(attempt.intent) && (!attempt.target.fresh || !!attempt.notes && notesAbsent(attempt.notes));
}

function localMirror(git: Git, expected: Reservation): boolean {
  const dir = claimsDir(git);
  if (!dir.ok || !expected.local) return false;
  const rows = readClaimDocuments(dir.value, CLAUDE_CODE_SOURCE);
  const { workspace } = expected.local.claim;
  return rows.ok && isDeepStrictEqual(rows.value.filter(({ claim }) => claim.workspace === workspace), [expected.local]);
}

function current(attempt: Attempt, git: Git, evidence: RuntimeBoardInputs | Reservation): boolean {
  const { target, tips, claims, cwd } = attempt;
  const feature = "refs/heads/" + target.branch;
  const reservation = claimRef(target.spec, target.phase);
  const refs = ["ref: refs/heads/" + target.defaultBranch + "\tHEAD", tips.main + "\tHEAD", target.head + "\t" + feature];
  if (tips.record) refs.push(tips.record + "\t" + RECORD_REF);
  if ("documents" in evidence) {
    for (const { sha, document: { claim } } of evidence.remoteDocuments ?? [])
      refs.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  } else refs.push(evidence.remote?.sha + "\t" + reservation);
  const filter = "documents" in evidence ? CLAIM_REFS + "/*" : reservation;
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", feature, RECORD_REF, filter], NETWORK);
  const head = git.out(["rev-parse", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const origin = claimOriginKey(git);
  return listed.ok && isDeepStrictEqual(refs.sort(), listed.value.split("\n").sort())
    && origin.ok && !!origin.value && ("documents" in evidence || (origin.value === evidence.originKey && localMirror(git, evidence)))
    && head.ok && head.value === target.head && branch.ok && branch.value === feature
    && verifiedIndexForRemoval(git) && !hasUncommittedChanges(cwd, claims.runner) && unchanged(attempt);
}

function checkedClaims(attempt: Attempt, taking: boolean): OwnershipDeps {
  const { claims, target, cwd, tips } = attempt;
  const { own, holder } = claims;
  const git = gitAt(cwd, claims.runner);
  let requireFree = taking;
  return {
    ...claims,
    verifyWriter(verify) {
      const writer = unchanged(attempt) ? claims.verifyWriter(verify) : changed;
      return writer.ok ? checkEntryBoard(git, target.spec, attempt.view) : writer;
    },
    async read() {
      const read = await claims.read();
      if (!read.ok) return read;
      const inputs = read.value;
      const { documents, remoteDocuments } = inputs;
      const selected = (claim: { spec: string; phase: string }) => claim.spec === target.spec && claim.phase === target.phase;
      if (requireFree && (documents.some(({ claim }) => selected(claim))
        || remoteDocuments?.some(({ document }) => selected(document.claim)))) return changed;
      requireFree = false;
      if (inputs.currentPath !== cwd || !isDeepStrictEqual(entryTips(inputs), tips)
        || documents.some(({ claim }) => sameSession(own, claim.ref) && !selected(claim))
        || remoteDocuments?.some(({ document: { claim }, holder: actor }) =>
          sameHolder(holder, actor) && sameSession(own, claim.ref) && !selected(claim))) return changed;
      const plan = pickupPlan({
        ...inputs,
        documents: documents.filter(({ claim }) => !selected(claim) || !sameSession(own, claim.ref)),
        remoteDocuments: remoteDocuments?.filter(({ document: { claim }, holder: actor }) =>
          !selected(claim) || !sameHolder(holder, actor) || !sameSession(own, claim.ref)),
      }, target, { own, user: holder.user }, git);
      if (!plan.ok) return plan;
      const inferred = taking && activeOrientation();
      if (inferred && !remoteDocuments?.some(({ document }) => selected(document.claim))
        && !await inferred.currentAtClaim(inputs)) return changed;
      return current(attempt, git, inputs) ? read : changed;
    },
  };
}

async function confirmClaim(attempt: Attempt): Promise<Result<Reservation>> {
  const { cwd, target: { spec, phase, branch }, claims: { own, holder } } = attempt;
  const preview = await previewOwnership(cwd, { action: "release", spec, phase }, checkedClaims(attempt, false));
  if (!preview.ok) return preview;
  const { local, remote } = preview.value;
  return local && remote && matchingMirror(local, remote, holder) && sameSession(local.claim.ref, own)
    && local.claim.workspace === cwd && local.claim.branch === branch ? preview : changed;
}

export async function takeEntryClaim(attempt: Attempt): Promise<Result<Reservation>> {
  const { cwd, target: { spec, phase } } = attempt;
  const taken = await managedOwnership(cwd, { action: "take", spec, phase }, checkedClaims(attempt, true));
  if (!taken.ok) return taken;
  return taken.value === "taken" ? confirmClaim(attempt) : changed;
}

function pinnedPorts(attempt: Attempt, expected: Reservation, board: ManagedBoardDeps): GitSeams {
  let attempted = false;
  return { recordPorts(git) {
    const ports = recordPortsOf(git, board);
    if (!ports) return;
    return { ...ports, port: {
      ...ports.port,
      commit(base, changes, message) {
        if (attempted || (base.kind === "at" ? base.sha : null) !== attempt.tips.record) return changed;
        const commit = ports.port.commit(base, changes, message);
        return commit.ok && current(attempt, git, expected) ? commit : changed;
      },
      push(commit, lease) {
        if (attempted || !unchanged(attempt) || !localMirror(git, expected))
          return { kind: "failed", reason: changed.reason };
        const clear = checkEntryBoard(git, attempt.target.spec, attempt.view);
        if (!clear.ok) return { kind: "failed", reason: clear.reason };
        attempted = true;
        const result = ports.port.push(commit, lease);
        return result.kind === "refused" ? { kind: "failed", reason: "board registration refused" } : result;
      },
    } };
  } };
}

export async function registerEntry(
  attempt: Attempt, expected: Reservation, generation: string, board: ManagedBoardDeps,
): Promise<Result<string>> {
  const { cwd, target: { spec } } = attempt;
  const result = await managedBoard(cwd, { action: "register", generation, spec, mode: "execute" }, {
    ...board, seams: pinnedPorts(attempt, expected, board),
  });
  if (!result.ok) return result;
  if (result.value.kind !== "registered") return changed;
  const { sha } = result.value;
  const verified = await confirmClaim({ ...attempt, tips: { ...attempt.tips, record: sha } });
  return verified.ok && isDeepStrictEqual(verified.value, expected) ? { ok: true, value: sha } : changed;
}
