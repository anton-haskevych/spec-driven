import { claimsOf } from "../claims/claim-store";
import { gitAt } from "../core/git";
import { isOffLimits } from "../core/off-limits";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import { storedMainTip } from "../sync/tips";
import { bookkeeping } from "../hub/change";
import { holding } from "../hub/lease";
import { olderThanHub, openHub, read, type Hub } from "../hub/open";
import { gitRecordPort } from "../record/ref";
import { projectHere } from "../workspaces/clone-hub";
import { boardUpkeep } from "./board-upkeep";
import { rememberUpkeep } from "./upkeep-notice";

async function movePlans(hub: Hub, root: string, project: string, name: string, epoch: number) {
  const git = gitAt(root, systemRunner);
  const lease = read(hub, db => holding(db, name, Date.now()));
  if (!lease.ok || lease.value?.epoch !== epoch) return;
  const holdsTurn = () => {
    const turn = read(hub, db => holding(db, name, Date.now()));
    return turn.ok && turn.value?.epoch === epoch && !olderThanHub();
  };
  const authorized = () => holdsTurn() && !isOffLimits(root, systemRunner) && projectHere(git)?.project === project;
  if (!authorized()) return;
  const branch = defaultBranch(root, systemRunner);
  const port = gitRecordPort(git);
  if (!branch || !port) return;
  const report = await boardUpkeep({ git, branch, port, asyncRunner: systemAsyncRunner, now: () => new Date(), authorized, holdsTurn,
    heardMain: () => storedMainTip(hub, project), heardClaims: () => claimsOf(hub, project) });
  if (!authorized()) return;
  if (report.problem && !report.moved.length && !report.pending.length && !report.imported?.length && !report.archives?.length) {
    bookkeeping.giveBackLease(hub, lease.value);
    return;
  }
  rememberUpkeep(hub, project, report);
}

const [root, project, name, epoch] = Bun.argv.slice(2);
if (root && project && name && epoch) {
  const hub = openHub();
  if (hub.ok) {
    try { await movePlans(hub.value, root, project, name, Number(epoch)); }
    finally { hub.value.close(); }
  }
}
