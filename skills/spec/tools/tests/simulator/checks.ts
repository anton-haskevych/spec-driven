import type { Crews } from "../../crew/rules/crews";
import type { Computer } from "./computer";
import { names, type Session } from "./fake-hosts";
import { hasPersonsEdits, isForCrews, placeNameOf, titleOf, type Phase } from "./plan";

// What must hold after every event. Judged from the sessions that really run and written apart from the rules, so a rule
// can't vouch for itself.

const LIVE = ["starting", "uncertain", "started"];
const SLOTS = 6;

// A cloud session that was closed goes on as long as it likes, and nobody reads its branch any more.
export const isClosed = ({ workers }: Crews, { id, host }: Session) => host === "claude-cloud" && workers.some(({ session, state }) => session === id && !LIVE.includes(state));

const live = ({ workers }: Crews) => workers.filter(({ state }) => LIVE.includes(state));

export function wrongNow({ store, plan, hosts, jobs, violations }: Computer): string[] {
  const crews = store.read();
  const placed = live(crews);
  // A person can always resume a session. Until we noticed, nothing we do can be blamed for it. A row that says "started"
  // is no proof while somebody who saw it ended is still about to save that.
  const isNoticed = ({ id, lookedBefore = [] }: Session) => lookedBefore.every(jobs.isGone) && placed.some((worker) => names(worker.session, id) && worker.state === "started");
  for (const session of hosts.sessions) if (session.byHand && isNoticed(session)) delete session.byHand;
  const running = hosts.sessions.filter((session) => hosts.alive(session) && !session.byHand && !isClosed(crews, session) && session.title.includes(" "));
  const ours = running.filter(({ title }) => / (execute|babysit) /.test(title));
  const twice = (keys: string[]) => keys.filter((key, at) => keys.indexOf(key) !== at);
  return [
    ...violations,
    ...plan.filter((phase) => hasPersonsEdits(phase) && !crews.claims.some((claim) => claim.spec === phase.spec && claim.phase === phase.id)).map((phase) => `${titleOf(phase)} was given away with a person's edits in its folder`),
    ...hosts.sessions.filter((session) => hosts.alive(session) && !isClosed(crews, session) && session.claimedIn === session.turns && !crews.claims.some((claim) => claim.session === session.id)).map(({ title }) => `${title} runs and its claim was given away`),
    ...twice(ours.map(({ title }) => title)).map((title) => `two sessions work on ${title}`),
    ...twice(ours.map(({ cwd }) => cwd)).map((cwd) => `two sessions work in ${cwd}`),
    ...(ours.filter(({ title, host }) => host !== "claude-cloud" && title.includes(" execute ")).length > SLOTS ? ["more sessions than slots"] : []),
    ...hosts.sessions.filter(({ id, gaveBack }) => gaveBack && placed.some((worker) => names(worker.session, id))).map(({ id }) => `${id} gave its phase back and still has its place`),
    ...crews.workers.filter(({ state, closing }) => (state === "ended") !== (closing !== undefined)).map(({ id, state }) => `${id} is ${state}, and what was found at its end says otherwise`),
    ...ours.filter(({ id, title }) => !placed.some((worker) => names(worker.session, id) || (worker.session === undefined && worker.title === title)))
      .map(({ title }) => `${title} runs and its place was given away`),
  ];
}

export function prerequisitesSettled(phase: Phase, plan: readonly Phase[], crews: Crews) {
  const active = live(crews);
  return phase.needs.every(need => plan.some(p => p.spec === phase.spec && p.id === need && p.done)
    && !active.some(w => w.kind === "execute" && w.spec === phase.spec && w.target === need))
    && (phase.needsMerged ?? []).every(ref => plan.some(p => p.spec + "#" + p.id === ref && p.merged));
}

// After a tick that nobody disturbed: a crew that runs, with work it could start and a free slot, has started it.
export function idle({ store, plan, hosts, outside }: Computer, crew: string): string[] {
  const crews = store.read();
  const run = crews.runs.find(({ id }) => id === crew)!;
  const placed = live(crews);
  const here = placed.filter(({ kind, cloud }) => kind === "execute" && !cloud);
  const own = here.filter((worker) => worker.run === run.id).length;
  const promised = crews.queue.places.filter(({ demand, offeredUntil }) => demand.crew !== run.id && offeredUntil !== undefined).length;
  const free = SLOTS - here.length - promised;
  if (run.state !== "running" || own >= run.workers || free <= 0) return [];
  const folders = [...placed, ...crews.workers.filter(({ astray }) => astray)].map(({ cwd }) => cwd);
  // A person stopped it or moved it to the cloud.
  const isTheirs = (phase: Phase) => {
    const last = crews.workers.findLast(w => w.kind === "execute" && w.spec === phase.spec && w.target === phase.id
      && (w.state !== "withdrawn" || w.cloud?.profile));
    return last?.closing?.stoodDown || last?.moveToCloud || (last?.cloud?.profile && (last.state === "withdrawn" || last.cloud.leaves?.why === "silent"));
  };
  // The crew has just tried it in the cloud. The next tick starts it here.
  const wasRefused = (phase: Phase) => { const last = crews.workers.findLast(({ spec, target }) => spec === phase.spec && target === phase.id); return last?.state === "withdrawn" && last.cloud?.filled; };
  const lost = plan.filter((phase) => phase.spec === run.spec && isForCrews(phase) && !phase.done && !phase.asked && !isTheirs(phase) && !wasRefused(phase) && !outside.mayRest(phase)
    && prerequisitesSettled(phase, plan, crews)
    && !crews.claims.some((claim) => claim.spec === phase.spec && claim.phase === phase.id)
    && !folders.includes(`/trees/${phase.spec}-${placeNameOf(phase)}`)
    && !placed.some((worker) => worker.spec === phase.spec && plan.some((other) => other.spec === worker.spec && other.id === worker.target && placeNameOf(other) === placeNameOf(phase)))
    && !hosts.sessions.some((session) => session.title === titleOf(phase) && hosts.alive(session) && !isClosed(crews, session)));
  return lost.length ? [`${crew} stays idle with ${free} free slots, and could start ${lost.map(titleOf).join(", ")}`] : [];
}

// Moments the random orders have to reach. Without them a green run says nothing.
export const MOMENTS = [
  "a session took the phase its tab was opened for", "a tab was opened for nothing",
  "a worker handed off and stayed open", "a crew waited in line", "a process died between the save and the send", "a start was found after its sender died", "a start never arrived",
  "a message was never confirmed", "a message was settled after its sender died", "a crew was taken over in the middle of a start", "a worker came back to its place", "a worker came back and its place was taken",
  "a crew's worker lost its phase to a person", "a phase was taken over by a process that died half way",
] as const;

export function momentsBetween(before: Crews, after: Crews, jobs: Computer["jobs"]): (typeof MOMENTS)[number][] {
  const changes = after.workers.map((worker) => ({ worker, was: before.workers.find(({ id }) => id === worker.id) }));
  const some = (moment: (typeof MOMENTS)[number], is: (change: (typeof changes)[number]) => boolean | undefined) => changes.some(is) ? [moment] : [];
  return [
    ...some("a session took the phase its tab was opened for", ({ worker, was }) => was?.state === "starting" && worker.state === "started"),
    ...some("a tab was opened for nothing", ({ worker }) => worker.leftWhy === "no session in its tab took the phase"),
    ...some("a worker handed off and stayed open", ({ worker }) => worker.leftWhy?.includes("handed off and idle")),
    ...(after.queue.places.some(({ offeredUntil }) => offeredUntil === undefined) ? ["a crew waited in line" as const] : []),
    ...some("a start was found after its sender died", ({ worker, was }) => was?.state === "uncertain" && !was.message && worker.state === "started" && worker.sender !== undefined && jobs.isGone(worker.sender)),
    ...some("a start never arrived", ({ worker }) => worker.leftWhy === "it was sent and never arrived"),
    ...some("a message was never confirmed", ({ worker }) => worker.leftWhy?.endsWith("whether its last message arrived")),
    ...some("a message was settled after its sender died", ({ worker, was }) => was?.state === "started" && was.message !== undefined && !worker.message && jobs.isGone(was.sender ?? "")),
    ...some("a worker came back to its place", ({ worker, was }) => was !== undefined && !LIVE.includes(was.state) && worker.state === "started"),
    ...some("a worker came back and its place was taken", ({ worker }) => worker.astray && !worker.closing?.takenOver),
    ...some("a crew's worker lost its phase to a person", ({ worker }) => worker.closing?.takenOver),
  ];
}
