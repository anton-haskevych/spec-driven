import { runAction, type Ran } from "../../core/run-action";
import { launch } from "../../crew/actions/launch";
import { take } from "../../crew/actions/tick";
import { workerRow } from "../../crew/actions/worker-row";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { admit, type Start } from "../../crew/rules/slots";
import { releaseEndedClaims } from "../../crew/settle-ended";
import { bookkeeping } from "../../hub/change";
import { cloudLink } from "../../runtime/claude/cloud-host";
import { weeklyLimit, weeklyLimitLine } from "../../runtime/claude/weekly-limit";
import type { CrewWorkers } from "./crew-workers";

// `crew launch execute … --cloud`, once nothing speaks against it any more.

interface Launching {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  by: string;
  start: Start;
  workers: CrewWorkers;
}

export const RESTART_THEM = "Open sessions here with an older plugin have to restart before they can use the board again.";

export async function launchInCloud(launching: Launching): Promise<string> {
  const { crews: { store, hub }, by, start, workers } = launching;
  // Asked before anybody is stopped for it, and again when the row is saved.
  const allowed = admit(store.read(), by, start, workers.now());
  if (allowed.kind !== "admitted") return `crew launch: ${allowed.reason}`;
  const stopped = bookkeeping.stopPluginsWithoutCloud(hub);
  if (!stopped.ok) return `crew launch: ${stopped.reason}`;
  const said = await startThere(launching);
  return [...stopped.value ? [RESTART_THEM] : [], ...said].join("\n");
}

async function startThere({ root, crews, deps, by, start, workers }: Launching): Promise<string[]> {
  const { store } = crews, admission = take(store, (now) => admit(now, by, start, workers.now()));
  if (admission.kind !== "admitted") return [`crew launch: ${admission.reason}`];
  const ran = await runAction(workerRow(store, by, admission.worker.id), launch(workers));
  // One that came to nothing gives its claim back at once, so the phase can start here.
  if (ran.kind === "finished" && ran.row?.state === "withdrawn") await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  return outcome(ran, start, deps);
}

function limitLine({ claudeHome, now }: Pick<CrewDeps, "claudeHome" | "now">): string {
  const at = now().getTime();
  return weeklyLimitLine(weeklyLimit(claudeHome, at), at);
}

export const startedInCloud = ({ spec, target, cloud }: Worker, deps: Pick<CrewDeps, "claudeHome" | "now">): string[] =>
  [`In the cloud: ${spec} ${target}${cloud?.session ? ` · ${cloudLink(cloud.session)}` : ""}`, limitLine(deps)];

function outcome(ran: Ran<Worker>, { title }: Start, deps: CrewDeps): string[] {
  if (ran.kind === "refused") return [`crew launch: ${ran.reason}`];
  const { row } = ran;
  if (row?.state === "started") return startedInCloud(row, deps);
  if (ran.kind === "finished") return [`crew launch: ${row?.leftWhy}`];
  return [`crew launch: nobody knows yet whether ${title} started in the cloud (${ran.reason}). Its phase is kept, and the ticks look for its first push for 15 minutes. Don't launch it again`, limitLine(deps)];
}
