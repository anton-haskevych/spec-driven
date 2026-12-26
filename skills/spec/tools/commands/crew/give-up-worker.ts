import { claimOfRow } from "../../claims/claim-row";
import { claimsOf } from "../../claims/claim-store";
import { isHere } from "../../claims/on-this-computer";
import type { Result } from "../../core/result";
import { lookAfterOne } from "../../crew/actions/tick";
import { workerRow } from "../../crew/actions/worker-row";
import { claimantOf, claimedWork } from "../../crew/claimant";
import type { CrewDeps } from "../../crew/deps";
import { blindness } from "../../crew/gather-liveness";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, nameOf, occupies, sameWork, withWorker, type Work, type Worker } from "../../crew/rules/crews";
import { givenUp } from "../../crew/rules/worker-life";
import { releaseEndedClaims } from "../../crew/settle-ended";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers, type CrewWorkers } from "./crew-workers";
import { stopStatus } from "../../crew/rules/cloud-run";
import { leaveCloud } from "./leave-cloud-worker";

// `crew give-up`: ends a worker nobody can read, because a person said that it is over. It may belong to a crew or to
// nobody, and its phase may be done already. Work that can't be seen may still run, so nothing else ever does this.

export const GIVE_UP_USAGE = "crew give-up execute <spec> <phase> | crew give-up babysit <spec> <group>";

interface GivingUp { root: string; crews: ProjectCrews; deps: CrewDeps; work: Work; by: string }

export async function giveUpWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const [kind, spec, target, ...extra] = args;
  if ((kind !== "execute" && kind !== "babysit") || !spec || !target || extra.length) return `usage: ${GIVE_UP_USAGE}`;
  const work: Work = { project: crews.project, kind, spec, target };
  const said = await giveUp({ root, crews, deps, work, by: ownSessionId(deps.env) ?? "" });
  return `crew give-up: ${said.ok ? said.value : said.reason}`;
}

async function giveUp(asked: GivingUp): Promise<Result<string>> {
  const { root, crews, deps, work, by } = asked;
  const workers = crewWorkers(crews, root, deps);
  const there = whoIsOn(crews, work);
  if (there?.cloud && occupies(there) && crews.store.read().workers.some(({ id }) => id === there.id)) return stopInCloud(asked, there, workers);
  const ended = await endIt(asked, workers);
  if (!ended.ok) return ended;
  const { waiting } = await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  if (there?.cloud) {
    const state = claimOn(crews, work) ? "is still claimed" : "is free again";
    return { ok: true, value: [nameOf(work) + " " + state + " · Cloud · provider unknown · remote stop unconfirmed", ...waiting].join("\n") };
  }
  const what = work.kind === "execute" ? "its slot and its folder" : "its folder";
  if (claimOn(crews, work)) return { ok: true, value: `${nameOf(work)} was given up. ${what.replace("its", "Its")} are free. Its claim is still there, and every crew tick here tries again.\n${waiting.join("\n")}` };
  return { ok: true, value: `${nameOf(work)} is free again, with ${what}. A running crew starts what is left of it on its next tick` };
}

// Its host can't prove an end, so its launch is closed on our side. Nobody reads its branch after that.
async function stopInCloud({ root, crews, deps, by }: GivingUp, worker: Worker, workers: CrewWorkers): Promise<Result<string>> {
  const { spec, target } = worker, left = await leaveCloud({ crews, deps, by, workers }, worker, { why: "stopped" });
  if (!left.ok) return left;
  const leaves = crews.store.read().workers.find(row => row.id === worker.id)?.cloud?.leaves;
  const status = leaves ? stopStatus(leaves) : "remote stop unconfirmed";
  if (!left.value) return { ok: true, value: `Stop requested for ${spec} ${target} · ${status}. It has five minutes for a last push. Nobody starts it again until the user says so: crew launch execute ${spec} ${target}` };
  const { waiting } = await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
  return { ok: true, value: [`Stopped tracking ${spec} ${target} · ${status}. What it pushed is kept, and anything it pushes later stays on its own branch. To go on: crew launch execute ${spec} ${target}`, ...left.value, ...waiting].join("\n") };
}

function claimOn({ hub, project }: ProjectCrews, work: Work) {
  const claims = claimsOf(hub, project);
  const found = claims.ok ? claims.value.find((claim) => isHere(claim) && sameWork(claimedWork(project, claim), work)) : undefined;
  return found && claimOfRow(found);
}

// Whoever is on it, or left and still has the claim. One that took its phase without a place has no row yet.
function whoIsOn(crews: ProjectCrews, work: Work): Worker | undefined {
  const rows = crews.store.read().workers.filter((worker) => sameWork(worker, work));
  const claim = claimOn(crews, work);
  return rows.find(occupies) ?? (claim && (rows.findLast((worker) => isSession(worker, claim.sessionId)) ?? claimantOf([], crews.project, claim)));
}

async function endIt({ crews, deps, work, by }: GivingUp, workers: CrewWorkers): Promise<Result<void>> {
  const { store } = crews;
  const done = { ok: true, value: undefined } as const, refuse = (reason: string) => ({ ok: false, reason } as const);
  const there = whoIsOn(crews, work);
  if (!there) return refuse(`nobody is on ${nameOf(work)}`);
  const claude = !there.cloud && deps.hosts.claude.listNow?.();
  const blind = workers.hostOf(there).listNow && claude && blindness(claude, deps);
  if (blind) return refuse(`${blind}, so it can't tell who else runs. Try from another session`);
  const row = workerRow(store, by, there.id);
  if (occupies(there)) await lookAfterOne({ store, by, workers }, there);
  const worker = row.read() ?? there;
  // That look found out what became of it.
  if (occupies(there) && !occupies(worker)) return done;
  const liveness = await workers.liveness(worker);
  if (liveness.kind === "ended" || worker.closing?.givenUp) return done;
  if (liveness.kind === "running") return refuse(`the worker on ${nameOf(work)} is still running. Close session ${worker.session} first`);
  const given = givenUp(worker, liveness, await workers.measure(worker), workers.now());
  if (!given.ok) return given;
  const refused = row.read() ? row.save(worker, given.value) : whyNot(store.change((all) => ({ ok: true, value: withWorker(all, given.value) })));
  return refused === undefined ? done : refuse(refused);
}

const whyNot = (saved: Result<unknown>) => saved.ok ? undefined : saved.reason;
