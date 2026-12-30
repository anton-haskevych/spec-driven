import * as fc from "fast-check";
import { workerRow } from "../../crew/actions/worker-row";
import { closedWork } from "../../crew/closed-work";
import { occupies, sameWork, type Worker } from "../../crew/rules/crews";
import type { Calm } from "./calm";
import { laneOf, type CloudDoes, type Wrong } from "./cloud-world";
import type { Computer } from "./computer";
import { apply, kinds, pick, type Event } from "./events";
import { isPersons } from "./plan";
import type { Playing } from "./play";
import type { Luck, Process } from "./processes";

// Cloud workers push, others push in between, their work comes back, and somebody ends them.

export type CloudEvent = Event
  | { what: "cloud"; which: number; does: CloudDoes }
  | { what: "goes wrong"; which: number; wrong: Wrong }
  | { what: "lane moves" | "move" | "restart phase"; which: number }
  | { what: "leave"; which: number; why: "stopped" | "back"; nth: number; luck: Luck }
  | { what: "message lost" | "limit" | "board drops" }
  // A tick whose nth call to the outside goes wrong. Carrying comes first in it.
  | { what: "bad tick"; crew: string; nth: number; luck: Luck }
  // The overseer asks for the cloud, and the nth call goes wrong. `arrives`: a start without an answer was one all the same.
  | { what: "launch in the cloud"; crew: string; which: number; nth: number; luck: Luck; arrives: boolean };

const which = fc.nat(3), crew = fc.constantFrom("crew-alpha", "crew-beta");
const of = <const What extends string>(...what: What[]) => fc.constantFrom(...what);

export const cloudKinds = [
  ...kinds,
  { weight: 25, arbitrary: fc.record({ what: of("cloud"), which, does: of("claims", "one task", "one task", "finishes", "finishes", "finishes", "all but done", "done too early", "asks", "asks", "dies") }) },
  { weight: 5, arbitrary: fc.record({ what: of("goes wrong"), which, wrong: of("conflict", "doctor", "key") }) },
  { weight: 7, arbitrary: fc.record({ what: of("lane moves", "move", "move", "restart phase"), which }) },
  { weight: 6, arbitrary: fc.record({ what: of("leave"), which, why: of("stopped", "back"), nth: fc.nat(3), luck: fc.constantFrom<Luck>("good", "good", "dies", "answer lost", "refused") }) },
  { weight: 5, arbitrary: fc.record({ what: of("message lost", "message lost", "limit", "board drops") }) },
  { weight: 8, arbitrary: fc.record({ what: of("answer"), crew }) },
  { weight: 5, arbitrary: fc.record({ what: of("wait"), seconds: fc.constantFrom(1900, 2800) }) },
  { weight: 15, arbitrary: fc.record({ what: of("bad tick"), crew, nth: fc.nat(6), luck: fc.constantFrom<Luck>("dies", "answer lost", "refused") }) },
  // The calls of a launch come last: folder, board, claim, branch, its own branch, start.
  { weight: 12, arbitrary: fc.record({ what: of("launch in the cloud"), crew, which, nth: fc.nat(8), luck: fc.constantFrom<Luck>("good", "good", "dies", "answer lost", "answer lost", "refused"), arrives: fc.boolean() }) },
] satisfies fc.WeightedArbitrary<CloudEvent>[];

export const cloudEvents: fc.Arbitrary<CloudEvent[]> = fc.array(fc.oneof(...cloudKinds), { minLength: 1, maxLength: 70, size: "max" });

const cloudRows = ({ store }: Computer) => store.read().workers.filter(({ cloud }) => cloud);

// The overseer asks for the cloud, and a crew's worker is on that phase here.
function moves(world: Computer, which: number): void {
  const { workers, runs } = world.store.read();
  const row = pick(workers.filter(({ kind, state, cloud, run }) => kind === "execute" && state === "started" && !cloud && run !== undefined), which);
  if (!row || row.moveToCloud) return;
  const by = runs.find(run => run.id === row.run)?.overseer;
  if (by && workerRow(world.store, by, row.id).save(row, { ...row, moveToCloud: { notes: [] } }) === undefined)
    world.cloud.movedAt.set(row.id, workers.length);
}

const waitsForPerson = ({ store, plan }: Computer) => {
  const { stoodDown, movesToCloud } = closedWork({ ok: true, value: store.read().workers }, []);
  return plan.filter(({ spec, id: phase, done }) => !done && (stoodDown({ spec, phase }) || movesToCloud({ spec, phase })?.isHeld));
};

async function startAgain(world: Computer, which = 0): Promise<void> {
  const phase = pick(waitsForPerson(world), which), run = phase && world.runOf(phase.spec);
  if (phase && run?.overseer) await world.jobs.finish((await world.launchNamed(run.id, phase.id, false)).id);
}

async function goesWrongAt({ jobs, reached }: Computer, job: Process, { nth, luck }: { nth: number; luck: Luck }): Promise<void> {
  for (let calls = 0; calls < nth; calls++) await jobs.advance(job.id);
  if (luck === "dies") {
    if (/^(publish|make) /.test(job.call)) reached.add("a launch died after its claim");
    // What is sent is saved first. Its host lets the process die after that.
    return / in the cloud$/.test(job.call) ? jobs.advance(job.id, "dies") : jobs.kill(job.id);
  }
  await jobs.advance(job.id, luck);
  return jobs.finish(job.id);
}

async function applyCloud(world: Computer, event: CloudEvent): Promise<void> {
  const onTheirWay = cloudRows(world).filter(({ state }) => state === "uncertain").map(({ id }) => id);
  await happens(world, event);
  if (cloudRows(world).some(({ id, state }) => state === "started" && onTheirWay.includes(id))) world.reached.add("a cloud start was found by its first push");
}

async function happens(world: Computer, event: CloudEvent): Promise<void> {
  const { hosts, cloud } = world;
  switch (event.what) {
    case "cloud": {
      const session = pick(hosts.sessions.filter(({ host }) => host === "claude-cloud"), event.which);
      return session && cloud.act(session, event.does);
    }
    case "goes wrong": { const row = pick(cloudRows(world), event.which); return row && cloud.goesWrong(row, event.wrong); }
    case "lane moves": { const row = pick(cloudRows(world), event.which); return row && cloud.laneMoves(row); }
    case "move": return moves(world, event.which);
    case "restart phase": return startAgain(world, event.which);
    case "message lost": cloud.losesNext = true; return;
    case "board drops": {
      const asked = cloud.questions.open().find(({ by, saved }) => by !== "crew" && saved === "here");
      if (asked && cloud.questions.drop(asked.by)) world.reached.add("the board did not keep a question");
      return;
    }
    case "limit": cloud.limitIsUsedUp = !cloud.limitIsUsedUp; return;
    case "leave": {
      const row = pick(cloudRows(world).filter(({ state }) => state === "uncertain" || state === "started"), event.which);
      return row && goesWrongAt(world, await world.leaveCloud(row.id, event.why), event);
    }
    case "bad tick": return goesWrongAt(world, await world.tick(event.crew), event);
    case "launch in the cloud": {
      cloud.losesStarts = !event.arrives;
      const job = await world.launchInCloud(event.crew, event.which);
      // The looks at the other workers come first, and there are more of them each time.
      while (job.state === "waiting" && !job.call.endsWith("for the cloud")) await world.jobs.advance(job.id);
      return goesWrongAt(world, job, event);
    }
    default: return apply(world, event);
  }
}

function wrong(world: Computer): string[] {
  const { store, cloud, hosts, reached } = world, { claims } = store.read(), rows = cloudRows(world);
  const hasClaim = (session: string | undefined) => claims.some((claim) => claim.session === session);
  if (rows.some((row) => cloud.lineOf(row).mind.answers.size)) reached.add("a worker acted on its answer");
  if (rows.some(({ leftWhy }) => leftWhy === QUIET)) reached.add("a quiet worker was closed");
  if (rows.some(({ closing, cloud }) => closing?.stoodDown && cloud?.leaves?.why === "stopped")) reached.add("a stopped worker left");
  if (rows.some(({ leftWhy }) => leftWhy === "was brought back to this computer")) reached.add("a phase was brought back");
  if (store.read().workers.some((worker, at, all) => worker.moveToCloud && !occupies(worker) && all.slice(cloud.movedAt.get(worker.id) ?? at + 1).some((other) => sameWork(other, worker) && other.cloud && other.state === "started"))) reached.add("a phase moved to the cloud");
  if (cloud.late.size) reached.add("a closed launch pushed");
  if (rows.some(({ leftWhy }) => leftWhy?.startsWith("nothing came from the cloud"))) reached.add("a cloud start never arrived");
  return [
    // A person can take the phase over from it.
    ...rows.filter((row) => row.state === "started" && !hasClaim(row.session) && !claims.some(({ spec, phase, session }) => spec === row.spec && phase === row.target && isPersons(session))).map(({ title }) => `${title} is in the cloud and lost its claim`),
    ...cloud.unsent().filter(({ by }) => !hasClaim(by)).map(({ task }) => `the claim went before the tick of ${task} was on the board`),
    ...cloud.ticks().filter(({ spec, phase, sha }) => !cloud.has(cloud.branches.get(laneOf(cloud.phaseOf({ spec, target: phase })))!, sha)).map(({ task, sha }) => `${task} is ticked with ${sha}, which is not on its branch`),
    ...rows.filter((row) => row.leftWhy === "finished its phase" && !cloud.phaseOf(row).done).map(({ title }) => `${title} ended as finished, and the board shows a task as open`),
    ...rows.flatMap((row) => [...cloud.lineOf(row).mind.answers].filter(([, times]) => times > 1).map(([question]) => `${row.title} acted twice on the answer to "${question}"`)),
    ...rows.filter((row) => row.leftWhy === QUIET && row.leftAt! - (cloud.lastPushAt(row) ?? row.claimedAt ?? 0) < (cloud.lastPushAt(row) === undefined ? 30 : 75) * 60_000).map(({ title }) => `${title} was closed as quiet, and it had pushed lately`),
    ...rows.filter((row) => row.leftWhy === QUIET && isParked(world, row) && cloud.questions.open().some(({ by }) => by === row.session)).map(({ title }) => `${title} was closed as quiet with its question open`),
    ...startedUnasked(world),
    ...[...cloud.branches].filter(([branch, tip]) => branch.startsWith("feat/") && [...cloud.late].some((sha) => cloud.has(tip, sha))).map(([branch]) => `${branch} has what was pushed for a closed launch`),
    ...rows.filter((row) => row.leftWhy?.startsWith("nothing came from the cloud") && (cloud.pushedAt(row) ?? Infinity) < row.sentAt! + 15 * 60_000).map(({ title }) => `${title} was closed as never arrived, and it had pushed in time`),
    ...rows.filter(({ session }) => hosts.sessions.filter(({ id }) => id === session).length > 1).map(({ title }) => `${title} was started twice`),
    ...rows.flatMap(({ id, title, cloud: run }) => { const last = run?.returned?.at(-1); return run?.returned?.some((each) => each !== last && each.about === last?.about && each.tip === last.tip) ? [`${title} (${id}) got the same back twice`] : []; }),
  ];
}

const QUIET = "went quiet in the cloud";
const isParked = ({ cloud }: Computer, row: Worker) => cloud.lineOf(row).commits.at(-1)?.notes.some(({ value }) => value === "parked") === true;

// After a stop nobody starts the phase unless a person asks. After a move nobody starts it here, and in the cloud once.
function startedUnasked({ store, named, cloud }: Computer): string[] {
  const { workers } = store.read();
  return workers.flatMap((worker, at) => {
    const isStopped = worker.closing?.stoodDown && worker.cloud, isMoved = worker.moveToCloud && !occupies(worker) && !worker.closing?.takenOver;
    if (!isStopped && !isMoved) return [];
    const later = workers.slice(cloud.movedAt.get(worker.id) ?? at + 1).filter((other) => sameWork(other, worker)), first = later.findIndex(({ id, state, run }) => named.has(id) || run === undefined || state !== "withdrawn");
    const tried = first < 0 ? later : later.slice(0, first + 1), byItself = tried.filter(({ id, run }) => run !== undefined && !named.has(id));
    if (isStopped) return byItself.map(({ title }) => `${title} was started again after a person stopped it`);
    return [...byItself.filter(({ cloud }) => !cloud).map(({ title }) => `${title} was started here after it moved to the cloud`),
      ...byItself.filter(({ cloud, sentAt }) => cloud && sentAt !== undefined).length > 1 ? [`${worker.title} was sent to the cloud twice after one wish`] : []];
  });
}

// People answer, and start again what they stopped. Whoever still lives in the cloud pushes something now and then.
// One that died after a second question is told several things in turn, and each gets its whole wait before it is closed.
const calm = (world: Computer): Calm => ({ rounds: 14, pauseMs: 31 * 60_000, isSettling: () => cloudRows(world).some(row => occupies(row) && !world.hosts.sessions.some(session => session.id === row.session && world.hosts.alive(session))), async eachRound() {
  const { cloud, hosts } = world;
  Object.assign(cloud, { losesNext: false, limitIsUsedUp: false });
  for (const question of cloud.questions.open()) cloud.questions.answer(question);
  for (const session of hosts.sessions) if (session.host === "claude-cloud") cloud.act(session, "claims");
  while (waitsForPerson(world).length) { const before = waitsForPerson(world).length; await startAgain(world); if (waitsForPerson(world).length === before) break; }
} });

function atTheEnd(world: Computer): string[] {
  const { cloud } = world, rows = cloudRows(world);
  return [
    ...rows.filter(occupies).map(({ title }) => `${title} never ends`),
    ...rows.filter((row) => world.store.read().claims.some(({ session }) => session === row.session)).map(({ title }) => `the claim of ${title} outlives it`),
    ...rows.filter(({ leftWhy, id, cloud: run }) => leftWhy === "finished its phase" && !cloud.delivered.has(`${id} ${run?.carried}`)).map(({ title }) => `${title} ended without a delivery`),
    ...rows.filter((row) => {
      const last = row.cloud?.returned?.at(-1), isHome = last && cloud.has(cloud.branches.get(laneOf(cloud.phaseOf(row)))!, last.tip);
      return row.state === "ended" && row.leftWhy !== "finished its phase" && last && !isHome && !cloud.notes.get(`${row.spec} ${row.target}`)?.includes(row.cloud!.branch);
    }).map(({ title }) => `nobody is told where the last commits of ${title} are`),
  ];
}

export const withCloud: Playing<CloudEvent> = { apply: applyCloud, wrong, calm, atTheEnd };

// Without them a green run says nothing.
export const CLOUD_MOMENTS = [
  "two ticks wanted the same worker", "a process died while it carried", "a landing was found done", "the board did not keep a tick",
  "a launch died after its claim", "a cloud start was found by its first push", "a cloud start never arrived", "a closed launch pushed",
  "a question is on the board", "the board did not keep a question", "an answer was sent again", "a worker acted on its answer", "a quiet worker was closed", "a stopped worker left", "a phase was brought back", "a phase moved to the cloud",
  "a person was asked", "a message was lost and said again", "the last commits stayed on their own branch",
] as const;
