import { normalizePhaseHint } from "../../context/request";
import { admitAndLaunch, lookAfterAll, type Choice } from "../../crew/actions/tick";
import { atWorkNow } from "../../crew/at-work";
import { factsOf } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import type { LaunchWorld, Told } from "../../crew/launch-ports";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { withWorker, occupies, sameWork, type CrewRun } from "../../crew/rules/crews";
import { admit, lastOn, type Start } from "../../crew/rules/slots";
import { startRefusal } from "../../crew/rules/takeover";
import { releaseEndedClaims, removeEndedSessions } from "../../crew/settle-ended";
import { knownWorker } from "../../crew/worker-identity";
import { deferStart, versionProblem, type WaitingStart } from "../../launch/document-starts";
import { launchRequest } from "../../launch/request";
import { launchedLine, launchTitle } from "../../launch/title";
import { appOf } from "../../runtime/identity";
import { ownSessionId } from "../../sessions/own";
import { askingCrew } from "./asking-crew";
import { crewLauncher, type CrewLauncher } from "./crew-launcher";
import { parseLaunch, type CrewLaunchRequest } from "./launch-request";
import { sendBeforeStart } from "./send-before-start";
import { secondLook } from "./second-look";
import { startCheck } from "./start-check";
import { requestedDestination, unavailable } from "./cloud-profile";
import { cloudObjection, noCloudSetup } from "./cloud-objection";
import { launchInCloud } from "./launch-in-cloud";
import { changePlace, afterMove } from "./other-place";
import type { ObserveBoard } from "./tick-world";
import { boardObserver } from "./observe-board";
import { finalPrReview, unfinishedFinal } from "./unfinished-final";

// `crew launch`: one worker the overseer names.

export async function launchWorker(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, observe: ObserveBoard = boardObserver(root, deps), saved?: WaitingStart): Promise<string> {
  const by = ownSessionId(deps.env) ?? "";
  const parsed = parseLaunch(args, by);
  if (!parsed.ok) return parsed.reason;
  const request = { ...parsed.value, ...(parsed.value.subCommand === "execute" && { target: normalizePhaseHint(parsed.value.target) }) };
  // A spec with a crew of its own is that crew's, also when nobody said so.
  const rows = crews.store.read();
  const own = crewOn(rows, crews, request.spec);
  const run = own && own.state !== "finished" ? own : crewOn(rows, crews, undefined);
  if (saved && saved.request.run !== run?.id) return "crew launch: crew changed";
  const refused = run ? startRefusal(run, by) : "there is no crew for this spec or for the whole board. Next: crew start";
  if (!run || refused) return `crew launch: ${refused}`;
  if (crews.heldUp !== undefined) return `crew launch: ${crews.heldUp}`;
  const valid = launchRequest([request.subCommand, request.spec, request.target, ...(request.hold ? ["hold"] : [])]);
  if (!valid.ok) return `crew launch: ${valid.reason}`;
  return unfinishedFinal(root, request, deps)
    ?? (saved ? undefined : deferStart(crews.project, request.spec, deps.env, {kind:"worker",root,args,run:run.id}))
    ?? launchNamed({ root, crews, deps, observe, by, run, request, saved });
}

interface Named {
  saved?: WaitingStart;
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
  const launches: Pick<LaunchWorld, "toldTo" | "objection"> = {
    toldTo: () => told,
    async objection(worker, remember) {
      const reason = kind === "execute" ? await secondLook({ root, crews, deps, observe, check, remember }, worker) : undefined;
      return reason ?? (named.saved && versionProblem(named.saved.versions, worker.cwd ?? root, deps.runner));
    },
  };
  const workers = crewLauncher(crews, root, deps, launches);
  const placing = store.read().workers.find(w => w.state === "starting" && w.run === run.id && sameWork(w, { project, kind, spec, target }));
  if (!placing?.cloud) await settleFirst(named, workers);
  const seen = store.read(), history = seen.workers.filter(w => sameWork(w, { project, kind, spec, target }));
  const there = kind === "execute" ? history.find(w => occupies(w) && w.run === run.id) : undefined;
  const selected = requestedDestination(request, deps, history);
  const changed = there && await changePlace({ root, crews, deps, by, workers, notes }, there, selected);
  if (changed) return changed;
  const moved = kind === "execute" ? afterMove(crews, { spec, phase: target }) : undefined;
  told = { ...told, notes: [...moved?.notes ?? [], ...notes] };
  const choice: Choice = { project, host: selected?.host ?? appOf(by), kind, spec, target, named: true,
    title: launchTitle(spec, kind, target), ...(selected && { cloud: true, profile: { home: selected.home } }) };
  const start = { ...choice, id: named.saved?.id ?? crypto.randomUUID(), run: run.id, sender: workers.me, previous: lastOn(seen, choice) };
  if (kind === "execute") {
    const first = await firstLook(named, check, workers);
    if (typeof first === "string") return `crew launch: ${first}`;
    const notReady = selected && (unavailable(selected.host, deps) ?? noCloudSetup(root, deps));
    if (notReady && !moved && !first.mergeBack && "phase" in first && first.phase.cloud !== false) return decline(named, start, notReady);
    if (notReady) return "crew launch: " + notReady;
    const against = request.cloud && cloudObjection({ root, crews, deps, request, selection: first });
    if (against) return `crew launch: ${against}`;
    told = { ...told, ...(first.facts.work && { work: first.facts.work }), ...(first.mergeBack && { mergeBack: true }), ...(first.review && { review: first.review }) };
  } else {
    const review = finalPrReview(root, request, deps);
    if (review) told = { ...told, review };
  }
  if (request.cloud) return launchInCloud({ root, crews, deps, by, start, workers });
  return startLocal(store, by, workers, start);
}

async function startLocal(store: ProjectCrews["store"], by: string, workers: CrewLauncher, start: Start) {
  const admission = admitAndLaunch({ store, by, workers }, () => start);
  if (admission.kind !== "admitted") return `crew launch: ${admission.reason}`;
  const ran = await admission.result;
  if (ran.kind === "refused") return `crew launch: ${ran.reason}`;
  const { row } = ran;
  if (row?.state === "started") return [workers.placementOf(row), launchedLine(knownWorker(row).id, start.title)].filter(Boolean).join("\n");
  return ran.kind === "waiting" ? `crew launch: nobody knows yet whether ${start.title} started (${ran.reason}). Its slot is kept and the next tick checks it again. Don't launch it again` : `crew launch: ${row?.leftWhy}`;
}

function decline({ crews: { store }, by, deps }: Named, start: Start, reason: string) {
  const now = deps.now().getTime();
  const saved = store.change(rows => {
    const allowed = admit(rows, by, start, now);
    if (allowed.kind !== "admitted") return { ok: false, reason: allowed.reason };
    const prior = rows.workers.find(row => row.id === start.previous);
    if (prior?.closing?.declined || (prior?.cloud?.profile && prior.state === "withdrawn")) return { ok: false, reason };
    const { project, host, kind, spec, target, title, id, run } = start;
    return { ok: true, value: withWorker(rows, { project, host, kind, spec, target, title, id, run, madeAt: now,
      state: "ended", leftAt: now, leftWhy: reason, closing: { stoodDown: true, declined: { home: start.profile!.home } } }) };
  });
  return "crew launch: " + (saved.ok ? reason : saved.reason);
}

// Somebody who ended a moment ago is not in the way. The next tick says what became of them.
async function settleFirst({ crews, root, deps, by }: Named, workers: CrewLauncher): Promise<void> {
  await removeEndedSessions(await lookAfterAll({ store: crews.store, by, workers }), workers);
  await releaseEndedClaims({ crews, root, runner: deps.runner, by, workers });
}

async function firstLook({ root, crews, deps, observe, run, request }: Named, check: ReturnType<typeof startCheck>, { seen }: CrewLauncher) {
  const unsent = await sendBeforeStart({ root, deps, spec: request.spec, phase: request.target });
  const answer = check(await observe({ spec: request.spec, readNow: "all" }), askingCrew(factsOf(crews, run.id)), unsent);
  if (typeof answer === "string") return answer;
  if ("kind" in answer) return answer.reason;
  const workers = crews.store.read().workers.filter(({ project }) => project === crews.project);
  const choice = answer.decide(atWorkNow({ workers, seen, world: answer.world, specs: [request.spec], root, runner: deps.runner }));
  if (typeof choice === "string" || !request.cloud) return choice;
  const phase = answer.world.states.get(request.spec)?.phases.find(p => p.id === request.target);
  return phase ? { ...choice, phase } : "the selected phase is missing";
}
