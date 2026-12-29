import type { Ran } from "../../core/run-action";
import { admitAndLaunch } from "../../crew/actions/tick";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { cloudKey, type Worker } from "../../crew/rules/crews";
import { admit, type Start } from "../../crew/rules/slots";
import { releaseEndedClaims } from "../../crew/settle-ended";
import { bookkeeping } from "../../hub/change";
import { APP_NAMES } from "../../runtime/identity";
import { cloudReference } from "../../crew/cloud-observer";
import { reportsSilence } from "../../crew/rules/cloud-times";
import { RESTART_THEM } from "./cloud-steps";
import type { CrewLauncher } from "./crew-launcher";
import { limitLine, renewLimit } from "./known-limit";

// `crew launch execute … --cloud`, once nothing speaks against it any more.

interface Launching {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  by: string;
  start: Start;
  workers: CrewLauncher;
}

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
  const admission = admitAndLaunch({ store: crews.store, by, workers }, () => start);
  if (admission.kind !== "admitted") return [`crew launch: ${admission.reason}`];
  const ran = await admission.result;
  if (ran.kind === "finished" && ran.row?.state === "withdrawn") await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  await renewLimit(crews.hub, deps, start.host, start.profile?.home);
  return outcome(ran, start, deps);
}

export function startedInCloud(worker: Worker, deps: Pick<CrewDeps, "hosts">): string {
  return `In the cloud: ${worker.spec} ${worker.target} · ${cloudAddress(worker, deps)}`;
}

export function cloudAddress(worker: Worker, deps: Pick<CrewDeps, "hosts">) {
  const key = cloudKey(worker.host), reference = cloudReference(deps.hosts[key], worker);
  const name = APP_NAMES[key];
  return !reference ? name : reference.startsWith(name) ? reference : name + " · " + reference;
}

function outcome(ran: Ran<Worker>, { title, host, profile }: Start, deps: CrewDeps): string[] {
  if (ran.kind === "refused") return [`crew launch: ${ran.reason}`];
  const { row } = ran;
  if (row?.state === "started") return [startedInCloud(row, deps), limitLine(deps, host, profile?.home)];
  if (ran.kind === "finished") return [`crew launch: ${row?.leftWhy} · ${APP_NAMES[cloudKey(host)]}`];
  const reference = row && cloudAddress(row, deps);
  const wait = reportsSilence({ host }) ? "Its phase stays claimed until handoff, a confirmed end or your instruction." : "Its phase is kept, and the ticks look for its first push for 15 minutes.";
  return [`crew launch: nobody knows yet whether ${title} started in the cloud (${ran.reason})${reference ? ` · ${reference}` : ""}. ${wait} Don't launch it again`, limitLine(deps, host, profile?.home)];
}
