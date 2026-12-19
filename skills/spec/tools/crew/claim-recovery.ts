import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { claimOrigin, claimOriginKey } from "../claims/managed-store";
import { deleteClaim } from "../claims/remote";
import { validClaimSha } from "../claims/remote-documents";
import { claimRef } from "../claims/remote-payload";
import { claimFile, claimFromRecord, type Claim } from "../claims/store";
import { stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { NETWORK } from "../core/remote-push";
import { crewId } from "../runtime/crew-host";
import { readReservations } from "./machine-participants";
import { canDispatch } from "./ordinary-capacity";
import { attemptFile } from "./pickup-evidence";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerReservation } from "./worker-ownership";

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

function remoteClaim(git: Git, destination: string, r: WorkerReservation) {
  const ref = claimRef(r.target.spec, r.target.id);
  const result = git.out(["ls-remote", "--refs", "--", destination, ref], NETWORK);
  if (!result.ok) return;
  if (!result.value) return null;
  const [sha] = result.value.split("\t");
  if (sha && validClaimSha(sha) && result.value === sha + "\t" + ref) return sha;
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

export function recoverableClaim(git: Git, row: ReservedWorker, head: string) {
  return held(git, row, head)?.id;
}

export function releaseStoppedClaim(git: Git, row: ReservedWorker, head: string, id: string, current: () => boolean) {
  const r = reservationOf(row);
  const match = () => held(git, row, head);
  const initial = match();
  if (!initial || initial.id !== id || !current()) return false;
  const { path, pending, text, sha, file, bytes, destination } = initial;
  if (text !== pending && !changeIfUnchanged(path, text, pending)) return false;
  if (initial.remote) {
    if (match()?.id !== id || !current()) return false;
    deleteClaim(git, r.target.spec, r.target.id, sha, destination);
  }
  const after = match();
  return after?.id === id && after.remote === null && current() && removeIfUnchanged(file, bytes);
}
