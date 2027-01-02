import { constants, setPriority } from "node:os";
import { stillPublished } from "./live-policy";
import { runsFromSource } from "../core/from-source";
import { allowedStatuses } from "../core/taxonomy";
import { isoDay } from "../core/schedule";
import { gitRecordPort } from "../record/ref";
import { confirmedRecord } from "../record/confirmed";
import { publishable, publishLive } from "./publish-live";
import { gitAt, gitCommonDir } from "../core/git";
import { bringLeftWork } from "./left-work";
import { systemAsyncRunner, systemRunner, withTimeLimit } from "../core/run";
import { documentsAt } from "../mainline/main-documents";
import { openUpkeep, type Upkeep } from "./keep-current";
import { storedMain, storedMainTip } from "./tips";
import { catchUpOnFolders } from "../board/catch-up";
import { defaultClaudeHome } from "../sessions/live";

// One look at the remote for sessions that are at work and commands that don't wait (look-soon.ts). Main's documents belong to
// it: what a spec needs from others is in its CLAUDE.md. With `--settle` it only puts what GitHub decided onto the board,
// with `--bring` it only fetches what others left, and with `--folders` it only reads folders.
const [mainDir, does, finish, ...more] = Bun.argv.slice(2);
// Nobody waits for a settle and nobody would end it, so it makes room for everybody else, and no Git of it hangs for good.
const isSettle = does === "--settle", SETTLE_GIT_MS = 20_000;
if (isSettle) setPriority(constants.priority.PRIORITY_LOW);
const upkeep = mainDir ? openUpkeep(mainDir, isSettle ? withTimeLimit(systemRunner, SETTLE_GIT_MS) : systemRunner, systemAsyncRunner) : undefined;
if (mainDir && upkeep?.ok) {
  if (isSettle) await upkeep.value.settle();
  else if (does === "--bring") await bring(mainDir, upkeep.value, [finish, ...more].filter((name) => name !== undefined));
  else {
    if (does !== "--folders") await look(mainDir, upkeep.value);
    // Last, so it doesn't slow down the command that started this.
    await catchUpOnFolders(mainDir, { runner: systemRunner, asyncRunner: systemAsyncRunner, claudeHome: defaultClaudeHome() }, () => new Date());
  }
  upkeep.value.close();
}

async function bring(cwd: string, { hub, project }: Upkeep, branches: readonly string[]): Promise<void> {
  const git = gitAt(cwd, systemRunner), common = gitCommonDir(git);
  if (common.ok) await bringLeftWork(hub, project, { cwd, git, network: systemAsyncRunner }, common.value, branches, Date.now);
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
    () => publishable(hub, project, allowedStatuses(mainDir), docs.value.specs()), finish, { tip: main.tip, heard: () => storedMainTip(hub, project), isPublished: () => stillPublished(git, main) });
}
