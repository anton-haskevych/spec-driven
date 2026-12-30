import { releaseEndedClaims, lookAfterPeople } from "../../crew/settle-ended";
import { gitAt } from "../../core/git";
import { isSession } from "../../crew/rules/crews";
import { ownSessionId } from "../../sessions/own";
import { sendWhatIsLeft } from "../../sync/start-sender";
import { senderOf } from "../../sync/write-ports";
import { hearKept } from "../../workspaces/kept-folders";
import { crewWorkers } from "./crew-workers";
import type { CrewsAtHand } from "./open-crews";
import { executionDeps } from "./runtime";

// For somebody who works without a crew: nobody else would notice that an earlier session of theirs ended. A crew's tick
// does the same for everybody. What can't be told now is asked again the next time somebody opens a spec.
export async function releaseLeftClaims(root: string, { crews, deps = executionDeps() }: CrewsAtHand): Promise<void> {
  if (!crews || crews.notMoved) return;
  const by = ownSessionId(deps.env) ?? "", workers = crewWorkers(crews, root, deps);
  try {
    await lookAfterPeople({ crews, by, workers });
    await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers, later: true });
    sendWhatIsLeft(crews.hub, crews.project, crews.commonDir, deps.now().getTime(), (start) => void senderOf(deps)(start));
    deps.sweepFolders?.(root);
  } catch { /* asked again the next time */ }
}

// Which finished folders stay, for a person who opens a spec. A crew's worker talks to nobody, and hearing it uses it up.
export function keptForPerson(root: string, { crews, deps = executionDeps() }: CrewsAtHand): string[] {
  const own = ownSessionId(deps.env);
  const isWorker = own !== undefined && crews?.store.read().workers.some((worker) => worker.run !== undefined && isSession(worker, own));
  return isWorker ? [] : hearKept(gitAt(root, deps.runner));
}
