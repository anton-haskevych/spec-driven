import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { readClaimDocuments } from "../claims/read-documents";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { readLocalPlans, type PlanReadDeps, type PlanSource } from "../plan/read-plans";
import { ghClient } from "../pr/gh";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { readReleased, type ReleasedLaunch } from "./launch-released";
import { readReservations } from "./machine-participants";
import { claimIdOf, refusalFor, type CurrentWork } from "./released-refusal";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { writeCommand, writeTarget, type SavedPlans, type Target } from "./write-command";

function heldBy(own: SessionRef, row: ReservedWorker): boolean {
  if ("handle" in row) return sameSession(row.handle.session, own);
  if (row.session) return sameSession(row.session, own);
  return own.source.runtime === "claude" && !!row.backgroundId && own.id.startsWith(row.backgroundId);
}

// Between the fact and the removal of its row, a closed launch still looks like work the caller holds.
function currentWork(repository: string, own: SessionRef, released: readonly ReleasedLaunch[]): CurrentWork[] {
  const closed = released.flatMap(({ fact }) => fact ? [fact] : []);
  const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
  const claimed = (claims.ok ? claims.value : []).filter(({ claim }) => sameSession(claim.ref, own))
    .map(({ claim }) => ({ spec: claim.spec, id: claim.phase, cwd: claim.workspace }));
  const reserved = (readReservations(repository) ?? []).filter(row => heldBy(own, row)).map(row => {
    const { target, cwd } = reservationOf(row);
    return { spec: target.spec, id: claimIdOf(target), cwd };
  });
  return [...claimed, ...reserved].filter(work =>
    !closed.some(({ target }) => target.spec === work.spec && claimIdOf(target) === work.id.toLowerCase()));
}

// Looked up before the lease, because GitHub may be slow. Only a caller with a closed launch pays for it.
function prBranch(cwd: string, target: Target | undefined, own: SessionRef, { runner }: PlanReadDeps): string | undefined {
  if (target?.kind !== "pr") return;
  const common = gitCommonDir(gitAt(cwd, runner));
  if (!common.ok || !readReleased(realpathSync.native(common.value), own).length) return;
  const pr = ghClient(cwd, runner).prView(target.number);
  return pr.ok ? pr.value.headRefName : undefined;
}

// The plan as last fetched, read only for a command whose target depends on it.
function savedPlans(cwd: string, deps: PlanReadDeps): SavedPlans {
  let plans: PlanSource | undefined;
  const open = () => (plans ??= readLocalPlans(cwd, deps, new Date()));
  return { state: spec => open().state(spec), joined: spec => open().joined(spec) };
}

// Refuses the writes of a worker whose crew launch was closed. Every other session passes after one folder read.
export function ownershipCheck(cwd: string, args: readonly string[], own: SessionRef | undefined, deps: PlanReadDeps) {
  const target = own && writeTarget(args);
  if (!own || !target) return () => undefined;
  const branch = prBranch(cwd, target, own, deps);
  return (stateDir: string): string | undefined => {
    const repository = realpathSync.native(dirname(stateDir));
    const released = readReleased(repository, own);
    if (!released.length) return;
    const command = writeCommand(target, savedPlans(cwd, deps), cwd, branch);
    return refusalFor(released, command, currentWork(repository, own, released), cwd);
  };
}
