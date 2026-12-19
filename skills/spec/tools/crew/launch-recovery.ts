import { recoverReceipt } from "./launch-receipt";
import { releaseUnplacedTab, unplacedTab } from "./independent";
import { launchScope } from "./pickup-scope";
import { isDeepStrictEqual } from "node:util";
import { ownSessionId } from "../sessions/own";
import { retireLauncher } from "../workspaces/interrupted-launch";
import { reservationContext, runIdentity } from "./background-admission";
import { runFileStore, type CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { workerTitle } from "./ordinary-capacity";
import { reservationOf } from "./reservations-document";
import { updateBackground } from "./reservations";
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
  const ctx = reservationContext(store.value, deps, current, text);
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
    const retired = launcher && launcher.launchKey === r.launchKey
      && retireLauncher(r.repository, launcher, deps.runner, unchanged, scopes);
    if (row.state === "outcome-unknown" && (row.inputDigest || r.checkout?.bootstrap) && await recoverReceipt(ctx, row, deps, store.value, text)) {
      confirmed.add(workerTitle(r.target));
      continue;
    }
    if (!retired) continue;
    if (row.state !== "starting" || row.session || row.backgroundId || r.checkout || r.cwd !== current.repository) continue;
    if ((await updateBackground(ctx, row, undefined)).ok) released.add(workerTitle(r.target));
  }
  return { released, confirmed };
}
