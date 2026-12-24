import { gitAt } from "../core/git";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { documentsAt } from "../mainline/main-documents";
import { openUpkeep } from "./keep-current";
import { storedMain } from "./tips";

// One look at the remote for sessions that are at work (look-soon.ts). Main's documents belong to it: what a spec needs from
// others is in its CLAUDE.md.
const mainDir = Bun.argv[2];
const upkeep = mainDir ? openUpkeep(mainDir, systemRunner, systemAsyncRunner) : undefined;
if (mainDir && upkeep?.ok) {
  const { hub, project } = upkeep.value;
  await upkeep.value.refresh({ every: 10_000, pulls: 120_000, patience: 5_000 });
  const main = storedMain(hub, project);
  if (main.ok && main.value) documentsAt(gitAt(mainDir, systemRunner), main.value.tip);
  upkeep.value.close();
}
