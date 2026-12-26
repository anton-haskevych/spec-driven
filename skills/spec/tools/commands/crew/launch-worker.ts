import { normalizePhaseHint } from "../../context/request";
import { admitAndLaunch, lookAfterAll, type Choice } from "../../crew/actions/tick";
import { atWorkNow } from "../../crew/at-work";
import { factsOf } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import type { LaunchWorld, Told } from "../../crew/launch-ports";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { cloudKey, occupies, sameWork, type CrewRun } from "../../crew/rules/crews";
import { lastOn } from "../../crew/rules/slots";
import { startRefusal } from "../../crew/rules/takeover";
import { releaseEndedClaims, removeEndedSessions } from "../../crew/settle-ended";
import { knownWorker } from "../../crew/worker-ports";
import { launchRequest } from "../../launch/request";
import { launchedLine, launchTitle } from "../../launch/title";
import { appOf } from "../../runtime/identity";
import { ownSessionId } from "../../sessions/own";
import { askingCrew } from "./asking-crew";
import { crewWorkers, type CrewWorkers } from "./crew-workers";
import { parseLaunch, type CrewLaunchRequest } from "./launch-request";
import { secondLook } from "./second-look";
import { startCheck } from "./start-check";
import { destination } from "./cloud-profile";
import { cloudObjection, noCloudSetup } from "./cloud-objection";
import { launchInCloud } from "./launch-in-cloud";
import { changePlace, afterMove } from "./other-place";
import type { ObserveBoard } from "./tick-world";
import { crewBoards } from "./tick-crew";
import { finalPrReview, unfinishedFinal } from "./unfinished-final";

// `crew launch`: one worker the overseer names.

export async function launchWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, observe: ObserveBoard = crewBoards(root, deps).observe): Promise<string> {
  const by = ownSessionId(deps.env) ?? "";
  const parsed = parseLaunch(args, by);
  if (!parsed.ok) return parsed.reason;
  const request = { ...parsed.value, ...(parsed.value.subCommand === "execute" && { target: normalizePhaseHint(parsed.value.target) }) };
  // A spec with a crew of its own is that crew's, also when nobody said so.
  const rows = crews.store.read();
  const own = crewOn(rows, crews, request.spec);
  const run = own && own.state !== "finished" ? own : crewOn(rows, crews, undefined);
  const refused = run ? startRefusal(run, by) : "there is no crew for this spec or for the whole board. Next: crew start";
  if (!run || refused) return `crew launch: ${refused}`;
  if (crews.heldUp !== undefined) return `crew launch: ${crews.heldUp}`;
  const valid = launchRequest([request.subCommand, request.spec, request.target, ...(request.hold ? ["hold"] : [])]);
  if (!valid.ok) return `crew launch: ${valid.reason}`;
  return unfinishedFinal(root, request, deps) ?? launchNamed({ root, crews, deps, observe, by, run, request });
}

interface Named {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  observe: ObserveBoard;
  by: string;
  run: CrewRun;
  request: CrewLaunchRequest;
}

async function launchNamed(named: Named): Promise<string> {
  const { root, crews, deps, observe, by, run, request } = named;
  const { store, project } = crews;
  const { subCommand: kind, spec, target, hold, notes } = request;
  const check = startCheck({ root, deps, request });
  let told: Told = { hold, notes };
  const since = deps.now().getTime();
  const launches: Pick<LaunchWorld, "toldTo" | "objection"> = {
    toldTo: () => told,
    objection: async (worker) => kind === "execute" ? secondLook({ root, crews, deps, observe, check, since }, worker) : undefined,
  };
  const workers = crewWorkers(crews, root, deps, launches);
  await settleFirst(named, workers);
  const there = kind === "execute" ? store.read().workers.find((worker) => occupies(worker) && worker.run === run.id && sameWork(worker, { project, kind, spec, target })) : undefined;
  const selected = request.cloud && destination(request.cloud, deps);
  const unavailable = request.cloud && deps.hosts[cloudKey(request.cloud)].unavailable;
  if (unavailable) return `crew launch: ${unavailable}`;
  const changed = there && await changePlace({ root, crews, deps, by, workers, notes }, there, selected);
  if (changed) return changed;
  const notReady = request.cloud && noCloudSetup(root, deps);
  if (notReady) return `crew launch: ${notReady}`;
  const moved = kind === "execute" ? afterMove(crews, by, { spec, phase: target }, !!request.cloud) : undefined;
  if (moved && !moved.ok) return `crew launch: ${moved.reason}`;
  told = { ...told, notes: [...moved?.value ?? [], ...notes] };
  // Before the board: whoever finishes this phase in between is then somebody new on it.
  const seen = store.read();
  if (kind === "execute") {
    const first = await firstLook(named, check, workers);
    if (typeof first === "string") return `crew launch: ${first}`;
    const against = request.cloud && cloudObjection({ root, crews, deps, request, selection: first });
    if (against) return `crew launch: ${against}`;
    told = { ...told, ...(first.mergeBack && { mergeBack: true }), ...(first.review && { review: first.review }) };
  } else {
    const review = finalPrReview(root, request, deps);
    if (review) told = { ...told, review };
  }
  const choice: Choice = { project, host: request.cloud ?? appOf(by), kind, spec, target, title: launchTitle(spec, kind, target), ...(selected && { cloud: true, profile: { home: selected.home } }) };
  const start = { ...choice, id: crypto.randomUUID(), run: run.id, sender: workers.me, previous: lastOn(seen, choice) };
  if (request.cloud) return launchInCloud({ root, crews, deps, by, start, workers });
  const admission = admitAndLaunch({ store, by, workers }, () => start);
  if (admission.kind !== "admitted") return `crew launch: ${admission.reason}`;
  const ran = await admission.result;
  if (ran.kind === "refused") return `crew launch: ${ran.reason}`;
  const { row } = ran;
  if (row?.state === "started") return [workers.placementOf(row), launchedLine(knownWorker(row).id, choice.title)].filter(Boolean).join("\n");
  return ran.kind === "waiting" ? `crew launch: nobody knows yet whether ${choice.title} started (${ran.reason}). Its slot is kept and the next tick checks it again. Don't launch it again` : `crew launch: ${row?.leftWhy}`;
}

// Somebody who ended a moment ago is not in the way. The next tick says what became of them.
async function settleFirst({ crews, root, deps, by }: Named, workers: CrewWorkers): Promise<void> {
  await removeEndedSessions(await lookAfterAll({ store: crews.store, by, workers }), workers);
  await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
}

async function firstLook({ root, crews, deps, observe, run, request }: Named, check: ReturnType<typeof startCheck>, { seen }: CrewWorkers) {
  const answer = check(await observe(), askingCrew(factsOf(crews, run.id)));
  if (typeof answer === "string") return answer;
  const workers = crews.store.read().workers.filter(({ project }) => project === crews.project);
  const choice = answer.decide(atWorkNow({ workers, seen, world: answer.world, specs: [request.spec], root, runner: deps.runner }));
  if (typeof choice === "string" || !request.cloud) return choice;
  const phase = answer.world.states.get(request.spec)?.phases.find(p => p.id === request.target);
  return phase ? { ...choice, phase } : "the selected phase is missing";
}
