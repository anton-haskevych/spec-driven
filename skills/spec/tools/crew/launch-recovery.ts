import { recoverReceipt } from "./launch-receipt";
import { releaseUnplacedTab, unplacedTab } from "./independent";
import { launchScope } from "./pickup-scope";
import { isDeepStrictEqual } from "node:util";
import { ownSessionId } from "../sessions/own";
import { exitedPreparation, retireLauncher } from "../workspaces/interrupted-launch";
import { reservationContext, runIdentity } from "./background-admission";
import { runFileStore, type CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { canDispatch, workerTitle } from "./ordinary-capacity";
import { reservationOf } from "./reservations-document";
import { unboundStart, updateBackground } from "./reservations";
import { parseRunFile } from "./run-state";

export async function recoverLaunches(root: string, deps: CrewDeps, text: string) {
  const released = new Set<string>();
  const confirmed = new Set<string>();
  const run = parseRunFile(text);
  if (!deps.machine?.automatic || !run.overseer || ownSessionId(deps.env) !== run.overseer) return { released, confirmed };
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
    if (r.user !== current.runner || r.machine !== current.owner.machine || !isDeepStrictEqual(r.source, current.owner.session.source)) continue;
    if (r.target.spec === current.spec && unplacedTab(row)) {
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
    if (!owner || !unboundStart(row) || run.launched.some(entry => entry.title === workerTitle(r.target))) continue;
    if (!retired && (r.target.kind !== "execute" || !exitedPreparation(r.repository, owner, deps.runner) || !unchanged())) continue;
    if (!canDispatch(r.repository, r.target, r.cwd)) continue;
    if ((await updateBackground(ctx, row, undefined)).ok) released.add(workerTitle(r.target));
  }
  return { released, confirmed, receipt: text };
}
