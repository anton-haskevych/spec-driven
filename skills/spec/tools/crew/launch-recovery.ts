import { prClaimId } from "../claims/pr-claim";
import type { HeldClaim } from "../claims/rules";
import { changeIfUnchanged } from "../claims/atomic-file";
import { storedGrant, writeGrant } from "./run-authority";
import { markedUnsent, unchangedPreparation } from "./launch-withdrawal";
import { recoverReceipt } from "./launch-receipt";
import { releaseUnplacedTab, unplacedTab } from "./independent";
import { launchScope } from "./pickup-scope";
import { isDeepStrictEqual } from "node:util";
import { ownSessionId } from "../sessions/own";
import { exitedPreparation, retireLauncher } from "../workspaces/interrupted-launch";
import { reservationContext, runIdentity } from "./background-admission";
import { runFileStore, type CrewDeps } from "./deps";
import { participant, readReservations } from "./machine-participants";
import { heldWork } from "./held-work";
import { endedRows } from "./holds";
import type { CodexReading } from "./worker-facts";
import { canDispatch } from "./ordinary-capacity";
import { workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import { removeWorker, unboundStart } from "./reservations";
import { parseRunFile } from "./run-state";

// Ordinary Codex launchers persist the root and input before turn/start.
// Only the placed, pre-root state can be withdrawn after the launcher exits.
function unsentPreparation(row: ReservedWorker) {
  if (row.state !== "outcome-unknown" || row.session || row.inputDigest || row.backgroundId) return false;
  const { source, checkout, launcher, launchKey, target } = row.reservation;
  return source.runtime === "codex" && target.kind === "execute" && launcher?.launchKey === launchKey
    && !!checkout?.progress && !checkout.bootstrap && !checkout.admission && !checkout.shutdown;
}

export async function recoverLaunches(root: string, deps: CrewDeps, text: string, claims: readonly HeldClaim[],
  codex: readonly CodexReading[] = []) {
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
  // An ended worker's row with the same title belongs to an earlier launch, never to this reservation.
  const ended = (title: string) => {
    if (!run.launched.some(entry => entry.title === title)) return [];
    const records = participant(current.repository, false);
    return records ? endedRows(title, current.run, records, heldWork(deps, current.repository, records, codex).holds) : [];
  };
  for (const row of saved.toReversed()) {
    const r = reservationOf(row);
    const { launcher } = r;
    const title = workerTitle(r.target);
    if (deps.pass && r.target.kind !== "execute") continue;
    if (r.user !== current.runner || r.machine !== current.owner.machine || !isDeepStrictEqual(r.source, current.owner.session.source)) continue;
    if (!deps.pass && r.target.spec === current.spec && unplacedTab(row)) {
      if ((await releaseUnplacedTab(root, deps, row, ctx.controlCurrent)).ok) released.add(title);
      continue;
    }
    if (r.run !== current.run || r.generation !== current.generation) continue;
    const unchanged = () => !!ctx.controlCurrent?.() && !!rows()?.some(w => isDeepStrictEqual(w, row));
    const scopes = [undefined, r.cwd].flatMap(cwd => launchScope(r.repository, r.target, cwd)?.scope ?? []);
    const owner = launcher?.launchKey === r.launchKey && launcher;
    const retired = owner && retireLauncher(r.repository, owner, deps.runner, unchanged, scopes);
    const start = row.state === "outcome-unknown" && row.inputDigest && row.session
      ? await deps.hosts[r.source.runtime].find({ title, cwd: r.cwd, thread: { id: row.session.id, digest: row.inputDigest } }, !!owner && exitedPreparation(r.repository, owner, deps.runner)) : undefined;
    // The first message proves which launch it is. What the worker did since then, such as a commit, changes nothing.
    if (row.state === "outcome-unknown" && start?.kind === "found" && start.worker.firstTurn) {
      const receipt = await recoverReceipt(ctx, row, deps, store.value, text, ended(title), start.worker.firstTurn);
      if (receipt) {
        confirmed.add(title);
        text = receipt;
        ctx = reservationContext(store.value, deps, current, text);
        continue;
      }
    }
    if (!owner || run.launched.some(entry => entry.title === title && !ended(title).some(old => old.id === entry.id))) continue;
    if (ctx.ordinary && (unsentPreparation(row) || (row.state === "outcome-unknown" && start?.kind === "absent" && markedUnsent(row)))) {
      if (!exitedPreparation(r.repository, owner, deps.runner) || !unchanged() || !unchangedPreparation(ctx, r, deps)) continue;
      const free = { ...ctx, controlCurrent: () => !!ctx.controlCurrent?.() && canDispatch(r.repository, r.target, r.cwd) };
      const result = await removeWorker(free, row, { kind: "withdrawn" }, "withdraw");
      if (result.ok) {
        released.add(title);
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
    if ((await removeWorker(withdrawal, row, { kind: "withdrawn" })).ok) released.add(title);
  }
  return { released, confirmed, receipt: text };
}
