import { prClaimId } from "../claims/pr-claim";
import type { HeldClaim } from "../claims/rules";
import { changeIfUnchanged } from "../claims/atomic-file";
import { storedGrant, writeGrant } from "./run-authority";
import { confirmedNonSend } from "./launch-withdrawal";
import { CHANGED, transaction } from "./reservation-transaction";
import { recoverReceipt, unchangedPreparation } from "./launch-receipt";
import { releaseUnplacedTab, unplacedTab } from "./independent";
import { launchScope } from "./pickup-scope";
import { isDeepStrictEqual } from "node:util";
import { ownSessionId } from "../sessions/own";
import { exitedPreparation, retireLauncher } from "../workspaces/interrupted-launch";
import { reservationContext, runIdentity } from "./background-admission";
import { runFileStore, type CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { canDispatch, workerTitle } from "./ordinary-capacity";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { unboundStart, updateBackground } from "./reservations";
import { parseRunFile } from "./run-state";

// Ordinary Codex launchers persist the root and input before turn/start.
// Only the placed, pre-root state can be withdrawn after the launcher exits.
export function unsentPreparation(row: ReservedWorker) {
  if (row.state !== "outcome-unknown" || row.session || row.inputDigest || row.backgroundId) return false;
  const { source, checkout, launcher, launchKey, target } = row.reservation;
  return source.runtime === "codex" && target.kind === "execute" && launcher?.launchKey === launchKey
    && !!checkout?.progress && !checkout.bootstrap && !checkout.admission && !checkout.shutdown;
}

export async function recoverLaunches(root: string, deps: CrewDeps, text: string, claims: readonly HeldClaim[]) {
  const released = new Set<string>();
  const confirmed = new Set<string>();
  const run = parseRunFile(text);
  if (!deps.machine?.automatic || !run.overseer || (deps.pass ? !deps.pass.authorized(text) : ownSessionId(deps.env) !== run.overseer)) return { released, confirmed };
  const store = runFileStore(root, deps.runner, run.spec);
  if (!store.ok || store.value.read() !== text) return { released, confirmed };
  const current = runIdentity(store.value, text, deps.machine.host);
  if (!current) return { released, confirmed };
  let ctx = reservationContext(store.value, deps, current, text);
  const rows = () => readReservations(current.repository);
  const saved = rows() ?? [];
  for (const row of saved.toReversed()) {
    const r = reservationOf(row);
    const { launcher } = r;
    if (deps.pass && r.target.kind !== "execute") continue;
    if (r.user !== current.runner || r.machine !== current.owner.machine || !isDeepStrictEqual(r.source, current.owner.session.source)) continue;
    if (!deps.pass && r.target.spec === current.spec && unplacedTab(row)) {
      if ((await releaseUnplacedTab(root, deps, row, ctx.controlCurrent)).ok) released.add(workerTitle(r.target));
      continue;
    }
    if (r.run !== current.run || r.generation !== current.generation) continue;
    const unchanged = () => !!ctx.controlCurrent?.() && !!rows()?.some(w => isDeepStrictEqual(w, row));
    const scopes = [undefined, r.cwd].flatMap(cwd => launchScope(r.repository, r.target, cwd)?.scope ?? []);
    const owner = launcher?.launchKey === r.launchKey && launcher;
    const retired = owner && retireLauncher(r.repository, owner, deps.runner, unchanged, scopes);
    if (row.state === "outcome-unknown" && (row.inputDigest || r.checkout?.bootstrap)) {
      const receipt = await recoverReceipt(ctx, row, deps, store.value, text);
      if (receipt) {
        confirmed.add(workerTitle(r.target));
        text = receipt;
        ctx = reservationContext(store.value, deps, current, text);
        continue;
      }
    }
    if (!owner || run.launched.some(entry => entry.title === workerTitle(r.target))) continue;
    if (ctx.ordinary && (unsentPreparation(row) || (row.state === "outcome-unknown" && await confirmedNonSend(row)))) {
      if (!exitedPreparation(r.repository, owner, deps.runner) || !unchanged() || !unchangedPreparation(ctx, r, deps)) continue;
      const result = await transaction(ctx, ({ workers }) => {
        const index = workers.findIndex(worker => isDeepStrictEqual(worker, row));
        if (index < 0 || !canDispatch(r.repository, r.target, r.cwd)) return CHANGED;
        workers.splice(index, 1);
        return { ok: true, value: true };
      }, undefined, r, "withdraw");
      if (result.ok) {
        released.add(workerTitle(r.target));
        const grant = storedGrant(text);
        if (grant?.attempt === r.launchKey) {
          const { attempt: _, ...prior } = grant;
          const reset = writeGrant(text, { ...prior, stage: "ready" });
          if (changeIfUnchanged(store.value.path, text, reset)) return { released, confirmed, receipt: reset };
        }
      }
      continue;
    }
    // Both launchers persist the binding before a send. A failed cancellation
    // can leave only this starting row after the writer removes its marker.
    if (!unboundStart(row) || (!retired && !exitedPreparation(r.repository, owner, deps.runner))) continue;
    const phase = r.target.kind === "babysit" ? prClaimId(r.target.id) : r.target.id;
    if (claims.some(({ claim }) => claim.spec === r.target.spec && claim.phase.toLowerCase() === phase.toLowerCase())) continue;
    const withdrawal = { ...ctx, controlCurrent: () => !!ctx.controlCurrent?.()
      && exitedPreparation(r.repository, owner, deps.runner) && canDispatch(r.repository, r.target, r.cwd) };
    if ((await updateBackground(withdrawal, row, undefined)).ok) released.add(workerTitle(r.target));
  }
  return { released, confirmed, receipt: text };
}
