import * as fc from "fast-check";
import { occupies, type Worker } from "../../crew/rules/crews";
import { laneOf, type CloudDoes, type Wrong } from "./cloud-world";
import type { Computer } from "./computer";
import { apply, kinds, pick, type Event } from "./events";
import type { Playing } from "./play";
import type { Luck, Process } from "./processes";

// Cloud workers push, others push in between, their work comes back, and somebody ends them.

export type CloudEvent = Event
  | { what: "cloud"; which: number; does: CloudDoes }
  | { what: "goes wrong"; which: number; wrong: Wrong }
  | { what: "lane moves" | "close"; which: number }
  // A tick whose nth call to the outside goes wrong. Carrying comes first in it.
  | { what: "bad tick"; crew: string; nth: number; luck: Luck }
  // The overseer asks for the cloud, and the nth call goes wrong. `arrives`: a start without an answer was one all the same.
  | { what: "launch in the cloud"; crew: string; which: number; nth: number; luck: Luck; arrives: boolean };

const which = fc.nat(3), crew = fc.constantFrom("crew-alpha", "crew-beta");
const of = <const What extends string>(...what: What[]) => fc.constantFrom(...what);

export const cloudEvents: fc.Arbitrary<CloudEvent[]> = fc.array(fc.oneof(
  ...kinds,
  { weight: 25, arbitrary: fc.record({ what: of("cloud"), which, does: of("claims", "one task", "one task", "finishes", "finishes", "finishes", "done too early", "dies") }) },
  { weight: 5, arbitrary: fc.record({ what: of("goes wrong"), which, wrong: of("conflict", "doctor", "key") }) },
  { weight: 5, arbitrary: fc.record({ what: of("lane moves", "close"), which }) },
  { weight: 15, arbitrary: fc.record({ what: of("bad tick"), crew, nth: fc.nat(6), luck: fc.constantFrom<Luck>("dies", "answer lost", "refused") }) },
  // The calls of a launch come last: folder, board, claim, branch, its own branch, start.
  { weight: 12, arbitrary: fc.record({ what: of("launch in the cloud"), crew, which, nth: fc.nat(8), luck: fc.constantFrom<Luck>("good", "good", "dies", "answer lost", "answer lost", "refused"), arrives: fc.boolean() }) },
), { minLength: 1, maxLength: 70, size: "max" });

const cloudRows = ({ store }: Computer) => store.read().workers.filter(({ cloud }) => cloud);

function close({ store, now }: Computer, { id }: Worker, wait: number) {
  store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((worker) => worker.id === id && worker.cloud && !worker.cloud.leaves ? { ...worker, cloud: { ...worker.cloud, leaves: { by: now() + wait, why: "back" } } } : worker) } }));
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
    case "close": { const row = pick(cloudRows(world).filter(occupies), event.which); return row && close(world, row, 300_000); }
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

const numberIn = (text: string) => /^Message \d+/.exec(text)?.[0];

function wrong(world: Computer): string[] {
  const { store, cloud, hosts, reached } = world, { claims } = store.read(), rows = cloudRows(world);
  const hasClaim = (session: string | undefined) => claims.some((claim) => claim.session === session);
  if (cloud.late.size) reached.add("a closed launch pushed");
  if (rows.some(({ leftWhy }) => leftWhy?.startsWith("nothing came from the cloud"))) reached.add("a cloud start never arrived");
  return [
    ...rows.filter((row) => row.state === "started" && !hasClaim(row.session)).map(({ title }) => `${title} is in the cloud and lost its claim`),
    ...cloud.unsent().filter(({ by }) => !hasClaim(by)).map(({ task }) => `the claim went before the tick of ${task} was on the board`),
    ...cloud.ticks().filter(({ spec, phase, sha }) => !cloud.has(cloud.branches.get(laneOf(cloud.phaseOf({ spec, target: phase })))!, sha)).map(({ task, sha }) => `${task} is ticked with ${sha}, which is not on its branch`),
    ...rows.filter((row) => row.leftWhy === "finished its phase" && !cloud.phaseOf(row).done).map(({ title }) => `${title} ended as finished, and the board shows a task as open`),
    ...hosts.sessions.filter(({ host, told }) => host === "claude-cloud" && new Set(told.map(numberIn)).size < told.length).map(({ title }) => `${title} got two messages with one number`),
    ...[...cloud.branches].filter(([branch, tip]) => branch.startsWith("feat/") && [...cloud.late].some((sha) => cloud.has(tip, sha))).map(([branch]) => `${branch} has what was pushed for a closed launch`),
    ...rows.filter((row) => row.leftWhy?.startsWith("nothing came from the cloud") && (cloud.pushedAt(row) ?? Infinity) < row.sentAt! + 15 * 60_000).map(({ title }) => `${title} was closed as never arrived, and it had pushed in time`),
    ...rows.filter(({ session }) => hosts.sessions.filter(({ id }) => id === session).length > 1).map(({ title }) => `${title} was started twice`),
    ...rows.flatMap(({ id, title, cloud: run }) => { const last = run?.returned?.at(-1); return run?.returned?.some((each) => each !== last && each.about === last?.about && each.tip === last.tip) ? [`${title} (${id}) got the same back twice`] : []; }),
  ];
}

// Nobody ends a session that fell silent by itself yet. A person closes it here.
function settle(world: Computer): void {
  for (const row of cloudRows(world)) if (occupies(row) && world.hosts.sessions.some(({ id, life }) => id === row.session && life === "died")) close(world, row, 0);
}

function atTheEnd(world: Computer): string[] {
  const { cloud } = world, rows = cloudRows(world);
  return [
    ...rows.filter(occupies).map(({ title }) => `${title} never ends`),
    ...rows.filter((row) => world.store.read().claims.some(({ session }) => session === row.session)).map(({ title }) => `the claim of ${title} outlives it`),
    ...rows.filter(({ leftWhy, id, cloud: run }) => leftWhy === "finished its phase" && !cloud.delivered.has(`${id} ${run?.carried}`)).map(({ title }) => `${title} ended without a delivery`),
    ...rows.filter((row) => {
      const last = row.cloud?.returned?.at(-1), isHome = last && cloud.has(cloud.branches.get(laneOf(cloud.phaseOf(row)))!, last.tip);
      return row.leftWhy === "was closed before it finished" && last && !isHome && !cloud.notes.get(`${row.spec} ${row.target}`)?.includes(row.cloud!.branch);
    }).map(({ title }) => `nobody is told where the last commits of ${title} are`),
  ];
}

export const withCloud: Playing<CloudEvent> = { apply: applyCloud, wrong, settle, atTheEnd };

// Without them a green run says nothing.
export const CLOUD_MOMENTS = [
  "two ticks wanted the same worker", "a process died while it carried", "a landing was found done", "the board did not keep a tick", "a delivery was made again",
  "a launch died after its claim", "a cloud start was found by its first push", "a cloud start never arrived", "a closed launch pushed",
  "a person was asked", "a message was lost and said again", "the last commits stayed on their own branch",
] as const;
