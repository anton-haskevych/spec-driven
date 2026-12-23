import { normalizePhaseHint } from "../../context/request";
import { runAction } from "../../core/run-action";
import { launch } from "../../crew/actions/launch";
import { lookAfterAll, take, type Choice } from "../../crew/actions/tick";
import { workerRow } from "../../crew/actions/worker-row";
import { atWorkNow } from "../../crew/at-work";
import { factsOf } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import type { LaunchWorld, Told } from "../../crew/launch-ports";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { admit, lastOn } from "../../crew/rules/slots";
import { startRefusal } from "../../crew/rules/takeover";
import { releaseEndedClaims, removeEndedSessions } from "../../crew/settle-ended";
import { knownWorker } from "../../crew/worker-ports";
import { launchRequest } from "../../launch/request";
import { launchedLine, launchTitle } from "../../launch/title";
import { appOf } from "../../runtime/identity";
import { legacyEffect } from "../../runtime/legacy-writer";
import { ownSessionId } from "../../sessions/own";
import { betweenWrites } from "../../workspaces/admission";
import { EditInProgress } from "../../workspaces/edit-marker";
import { askingCrew } from "./asking-crew";
import { crewWorkers, type CrewWorkers } from "./crew-workers";
import { parseLaunch, type CrewLaunchRequest } from "./launch-request";
import { secondLook } from "./second-look";
import { startCheck, type Selection } from "./start-check";
import type { ObserveBoard } from "./tick-world";
import { crewBoards } from "./tick-crew";
import { finalPrReview, unfinishedFinal } from "./unfinished-final";

// `crew launch`: one worker the overseer names.

export async function launchWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, observe: ObserveBoard = crewBoards(root, deps).observe): Promise<string> {
  const parsed = parseLaunch(args);
  if (!parsed.ok) return parsed.reason;
  const request = { ...parsed.value, ...(parsed.value.subCommand === "execute" && { target: normalizePhaseHint(parsed.value.target) }) };
  const by = ownSessionId(deps.env) ?? "";
  // A spec with a crew of its own is that crew's, also when nobody said so.
  const rows = crews.store.read();
  const own = crewOn(rows, crews, request.spec);
  const run = own && own.state !== "finished" ? own : crewOn(rows, crews, undefined);
  const refused = run ? startRefusal(run, by) : "there is no crew for this spec or for the whole board. Next: crew start";
  if (!run || refused) return `crew launch: ${refused}`;
  if (crews.heldUp !== undefined) return `crew launch: ${crews.heldUp}`;
  const valid = launchRequest([request.subCommand, request.spec, request.target, ...(request.hold ? ["hold"] : [])]);
  if (!valid.ok) return `crew launch: ${valid.reason}`;
  return unfinishedFinal(root, request, deps) ?? betweenWrites(() => launchNamed({ root, crews, deps, observe, by, run, request }));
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
    async objection(worker) {
      const against = kind === "execute" ? await secondLook({ root, crews, deps, observe, check, since }, worker) : undefined;
      return against instanceof EditInProgress ? editLine(against) : against;
    },
  };
  const workers = crewWorkers(crews, root, deps, launches);
  await settleFirst(named, workers);
  // Before the board: whoever finishes this phase in between is then somebody new on it.
  const seen = store.read();
  if (kind === "execute") {
    const first = await firstLook(named, check, workers);
    if (first instanceof EditInProgress) return editLine(first);
    if (typeof first === "string") return `crew launch: ${first}`;
    told = { ...told, ...(first.mergeBack && { mergeBack: true }), ...(first.review && { review: first.review }) };
  } else {
    const review = finalPrReview(root, request, deps);
    if (review) told = { ...told, review };
  }
  const choice: Choice = { project, host: appOf(by), kind, spec, target, title: launchTitle(spec, kind, target) };
  const admission = take(store, (now) => admit(now, by, { ...choice, id: crypto.randomUUID(), run: run.id, sender: workers.me, previous: lastOn(seen, choice) }, workers.now()));
  if (admission.kind !== "admitted") return `crew launch: ${admission.reason}`;
  const ran = await runAction(workerRow(store, by, admission.worker.id), launch(workers));
  if (ran.kind === "refused") return `crew launch: ${ran.reason}`;
  const { row } = ran;
  if (row?.state === "started") return [workers.placementOf(row), launchedLine(knownWorker(row).id, choice.title)].filter(Boolean).join("\n");
  return ran.kind === "waiting" ? `crew launch: nobody knows yet whether ${choice.title} started (${ran.reason}). Its slot is kept and the next tick checks it again. Don't launch it again` : `crew launch: ${row?.leftWhy}`;
}

const editLine = ({ reason }: EditInProgress) => `${reason} · run crew tick to reassess`;

// Somebody who ended a moment ago is not in the way. The next tick says what became of them.
async function settleFirst({ crews, root, deps, by }: Named, workers: CrewWorkers): Promise<void> {
  await removeEndedSessions(await lookAfterAll({ store: crews.store, by, workers }), workers);
  await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers, leased: (work) => legacyEffect(root, deps.runner, work, { operation: "crew launch" }) });
}

async function firstLook({ root, crews, deps, observe, run, request }: Named, check: ReturnType<typeof startCheck>, { seen }: CrewWorkers): Promise<Selection | EditInProgress | string> {
  const answer = check(await observe(), askingCrew(factsOf(crews, run.id)));
  if (typeof answer === "string") return answer;
  const workers = crews.store.read().workers.filter(({ project }) => project === crews.project);
  return answer.decide(atWorkNow({ workers, seen, world: answer.world, specs: [request.spec], root, runner: deps.runner }));
}
