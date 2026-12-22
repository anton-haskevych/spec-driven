import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { claimOrigin, claimOriginKey } from "../claims/managed-store";
import { deleteClaim, fetchClaims, readHolder, remoteClaimOf } from "../claims/remote";
import { validClaimSha } from "../claims/remote-documents";
import { claimRef, decodeRemotePayload, sameHolder, type Holder } from "../claims/remote-payload";
import { prClaimId } from "../claims/pr-claim";
import { claimFile, claimFromRecord, type Claim } from "../claims/store";
import { stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { NETWORK } from "../core/remote-push";
import { crewId } from "../runtime/crew-host";
import { readReservations } from "./machine-participants";
import { canDispatch } from "./ordinary-capacity";
import { attemptFile } from "./pickup-evidence";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerHandle, WorkerReservation } from "./worker-ownership";
import { checkoutProblem } from "./worker-progress";

function localFile(r: WorkerReservation) {
  return claimFile(stateDirIn(r.repository, "claims"), r.target.spec, r.target.id);
}

function identity(row: ReservedWorker, bytes: string, origin: string, sha: string) {
  const r = reservationOf(row);
  const session = "handle" in row ? row.handle.session : row.session;
  const turn = "handle" in row ? row.handle.turn : row.backgroundId;
  const claim = claimFromRecord(parseJson(bytes));
  if (!claim || !session || !turn || !r.checkout || claim.workspace !== r.cwd || claim.branch !== r.checkout.branch
    || claim.spec !== r.target.spec || claim.phase !== r.target.id || claim.sessionId !== crewId(session)) return;
  return Bun.SHA256.hash(JSON.stringify([attemptFile(r), r.revision, r.user, r.machine, r.slot, session, turn, bytes, origin, sha]), "hex");
}

export function bindClaim(git: Git, r: WorkerReservation) {
  if (!r.checkout || r.target.kind !== "execute") return;
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value) return;
  const key = origin.value;
  return (claim: Claim, sha: string) => {
    const row = readReservations(r.repository)?.find(w => isDeepStrictEqual(reservationOf(w), r));
    const bytes = JSON.stringify(claim);
    const current = claimOriginKey(git);
    if (!row || !current.ok || current.value !== key || readIfPresent(localFile(r)) !== bytes || !validClaimSha(sha)) return;
    const id = identity(row, bytes, key, sha);
    if (id) changeIfUnchanged(attemptFile(r) + ".claim", undefined, sha + " " + id);
  };
}

// A released claim still has its acquisition receipt. Reconstruct the original
// bytes from the local claim commit without taking or deleting a claim.
export function matchesAcquisition(git: Git, row: ReservedWorker) {
  const r = reservationOf(row);
  const receipt = readIfPresent(attemptFile(r) + ".claim");
  const sha = receipt?.split(" ")[0];
  if (!sha || !validClaimSha(sha)) return false;
  const origin = claimOriginKey(git);
  const message = git.out(["--no-replace-objects", "show", "--no-patch", "--format=%B", sha]);
  const remote = message.ok && decodeRemotePayload(message.value);
  if (!origin.ok || !origin.value || !remote || !sameHolder(remote.holder, { user: r.user, host: r.machine })) return false;
  const id = identity(row, JSON.stringify(remote.claim), origin.value, sha);
  return !!id && receipt === sha + " " + id;
}

function remoteClaim(git: Git, destination: string, r: WorkerReservation, phase = r.target.id) {
  const ref = claimRef(r.target.spec, phase);
  const result = git.out(["ls-remote", "--refs", "--", destination, ref], NETWORK);
  if (!result.ok) return;
  if (!result.value) return null;
  const [sha] = result.value.split("\t");
  if (sha && validClaimSha(sha) && result.value === sha + "\t" + ref) return sha;
}

// Older babysitters have a mirrored pr-<group> claim but no execution pickup receipt.
export function ownsPrClaim(git: Git, { reservation: r, session }: WorkerHandle) {
  if (!r.checkout || r.target.kind !== "babysit" || checkoutProblem(git, r, false)) return false;
  const phase = prClaimId(r.target.id);
  const file = claimFile(stateDirIn(r.repository, "claims"), r.target.spec, phase);
  const bytes = readIfPresent(file);
  const claim = bytes && claimFromRecord(parseJson(bytes));
  if (!claim || claim.spec !== r.target.spec || claim.phase !== phase || claim.sessionId !== crewId(session)
    || claim.workspace !== r.cwd || claim.branch !== r.checkout.branch) return false;
  const origin = claimOrigin(git);
  const sha = origin.ok && origin.value && remoteClaim(git, origin.value.destination, r, phase);
  if (!sha) return false;
  const message = git.out(["--no-replace-objects", "show", "--no-patch", "--format=%B", sha]);
  const remote = message.ok && decodeRemotePayload(message.value);
  return !!remote && isDeepStrictEqual(remote.claim, claim)
    && sameHolder(remote.holder, { user: r.user, host: r.machine })
    && readIfPresent(file) === bytes && canDispatch(r.repository, r.target, r.cwd, bytes);
}

function held(git: Git, row: ReservedWorker, head: string) {
  const r = reservationOf(row);
  const path = attemptFile(r) + ".claim";
  const text = readIfPresent(path);
  const sha = text?.split(" ")[0];
  if (!sha || !validClaimSha(sha)) return;
  const file = localFile(r);
  const bytes = readIfPresent(file);
  const origin = claimOrigin(git);
  if (!bytes || !origin.ok || !origin.value || !canDispatch(r.repository, r.target, r.cwd, bytes)) return;
  const { key, destination } = origin.value;
  const id = identity(row, bytes, key, sha);
  const saved = sha + " " + id;
  const pending = saved + " " + head;
  if (!id || (text !== saved && text !== pending)) return;
  const remote = remoteClaim(git, destination, r);
  if (remote !== sha && !(remote === null && text === pending)) return;
  return { file, bytes, path, pending, text, sha, remote, destination, id };
}

export function ownsExecutionClaim(git: Git, row: ReservedWorker, head: string) {
  const proof = held(git, row, head);
  return proof?.remote && proof.text !== proof.pending ? proof.id : undefined;
}

export function recoverableClaim(git: Git, row: ReservedWorker, head: string) {
  return held(git, row, head)?.id;
}

export type ClaimRelease = { kind: "released" | "none" } | { kind: "refused"; reason: string };

// An ended worker's own claim, on this computer and on origin. No receipt is needed: a claim taken offline has none,
// and a stop between the two deletes leaves only the local file, which still names the same session.
export function releaseEndedClaim(git: Git, row: ReservedWorker, current: () => boolean): ClaimRelease {
  const r = reservationOf(row);
  const phase = r.target.kind === "execute" ? r.target.id : prClaimId(r.target.id);
  const file = claimFile(stateDirIn(r.repository, "claims"), r.target.spec, phase);
  const refused = (reason: string) => ({ kind: "refused", reason } as const);
  const bytes = readIfPresent(file);
  if (bytes === undefined) return { kind: "none" };
  const claim = claimFromRecord(parseJson(bytes));
  if (!claim) return refused("its claim file cannot be read: " + file);
  // Somebody took the phase over. That claim is theirs.
  if (!claimedBy(row, claim)) return { kind: "none" };
  if (claim.workspace !== r.cwd || (r.checkout && claim.branch !== undefined && claim.branch !== r.checkout.branch))
    return refused("its claim names another folder or branch: " + claim.workspace);
  return releaseBytes(git, file, bytes, claim, { user: r.user, host: r.machine }, current);
}

// The claim of an ended session without a reservation. Its file and its copy on origin must both still name it.
export function releaseExactClaim(git: Git, repository: string, claim: Claim, host: string, current: () => boolean): ClaimRelease {
  const file = claimFile(stateDirIn(repository, "claims"), claim.spec, claim.phase);
  const bytes = readIfPresent(file);
  const now = bytes && claimFromRecord(parseJson(bytes));
  if (!bytes || !now || !sameClaim(now, claim)) return { kind: "none" };
  return releaseBytes(git, file, bytes, claim, readHolder(git, host), current);
}

function releaseBytes(git: Git, file: string, bytes: string, claim: Claim, holder: Holder, current: () => boolean): ClaimRelease {
  const refused = (reason: string) => ({ kind: "refused", reason } as const);
  if (git.out(["remote", "get-url", "origin"]).ok) {
    const remote = fetchClaims(git);
    if (!remote.ok) return refused("origin did not say who holds its claim (" + remote.reason + ")");
    const published = remoteClaimOf(remote.value, claim.spec, claim.phase);
    if (published && sameHolder(published.holder, holder) && sameClaim(published.claim, claim)) {
      if (!current()) return refused("it changed while it was being closed");
      const deleted = deleteClaim(git, claim.spec, claim.phase, published.sha);
      if (deleted.kind !== "pushed") return refused("origin did not confirm that its claim was released");
    }
  }
  if (!current() || !removeIfUnchanged(file, bytes)) return refused("its claim changed while it was being closed");
  return { kind: "released" };
}

function claimedBy(row: ReservedWorker, { sessionId }: Claim): boolean {
  if ("handle" in row) return sessionId === crewId(row.handle.session);
  if (row.session) return sessionId === crewId(row.session);
  return !!row.backgroundId && sessionId.startsWith(row.backgroundId);
}

function sameClaim(a: Claim, b: Claim): boolean {
  return a.sessionId === b.sessionId && a.workspace === b.workspace && a.claimedAt === b.claimedAt;
}
