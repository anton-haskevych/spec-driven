import { stillPublished } from "./live-policy";
import { runsFromSource } from "../core/from-source";
import { allowedStatuses } from "../core/taxonomy";
import { isoDay } from "../core/schedule";
import { gitRecordPort } from "../record/ref";
import { confirmedRecord } from "../record/confirmed";
import { publishable, publishLive } from "./publish-live";
import { gitAt } from "../core/git";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { documentsAt } from "../mainline/main-documents";
import { openUpkeep, type Upkeep } from "./keep-current";
import { storedMain } from "./tips";

// One look at the remote for sessions that are at work and commands that don't wait (look-soon.ts). Main's documents belong to
// it: what a spec needs from others is in its CLAUDE.md. With `--settle` it only puts what GitHub decided onto the board.
const [mainDir, does, finish] = Bun.argv.slice(2);
const upkeep = mainDir ? openUpkeep(mainDir, systemRunner, systemAsyncRunner) : undefined;
if (mainDir && upkeep?.ok) {
  if (does === "--settle") await upkeep.value.settle();
  else await look(mainDir, upkeep.value);
  upkeep.value.close();
}

async function look(mainDir: string, { hub, project, refresh }: Upkeep): Promise<void> {
  await refresh({ every: 10_000, pulls: 120_000, patience: 5_000 });
  const current = storedMain(hub, project);
  const main = current.ok && current.value;
  const git = gitAt(mainDir, systemRunner);
  const docs = main && documentsAt(git, main.tip);
  if (!finish || !main || !docs || !docs.ok || runsFromSource()) return;
  const observed = confirmedRecord(hub, project), port = gitRecordPort(git);
  if (observed.ok && port) await publishLive(port, observed.value, new Map(), isoDay(new Date()),
    () => publishable(hub, project, allowedStatuses(mainDir), docs.value.specs()), finish, () => stillPublished(git, main));
}
