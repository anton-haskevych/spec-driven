import * as fc from "fast-check";
import { occupies, type Worker } from "../../crew/rules/crews";
import { laneOf, type CloudDoes, type Wrong } from "./cloud-world";
import type { Computer } from "./computer";
import { apply, kinds, pick, type Event } from "./events";
import type { Playing } from "./play";
import type { Luck } from "./processes";

// Cloud workers push, others push in between, their work comes back, and somebody ends them.

export type CloudEvent = Event
  | { what: "cloud"; which: number; does: CloudDoes }
  | { what: "goes wrong"; which: number; wrong: Wrong }
  | { what: "lane moves" | "close"; which: number }
  // A tick whose nth call to the outside goes wrong. Carrying comes first in it.
  | { what: "bad tick"; crew: string; nth: number; luck: Luck };

const which = fc.nat(3);
const of = <const What extends string>(...what: What[]) => fc.constantFrom(...what);

export const cloudEvents: fc.Arbitrary<CloudEvent[]> = fc.array(fc.oneof(
  ...kinds,
  { weight: 25, arbitrary: fc.record({ what: of("cloud"), which, does: of("claims", "one task", "one task", "finishes", "finishes", "finishes", "done too early", "dies") }) },
  { weight: 5, arbitrary: fc.record({ what: of("goes wrong"), which, wrong: of("conflict", "doctor", "key") }) },
  { weight: 5, arbitrary: fc.record({ what: of("lane moves", "close"), which }) },
  { weight: 15, arbitrary: fc.record({ what: of("bad tick"), crew: of("crew-alpha", "crew-beta"), nth: fc.nat(6), luck: fc.constantFrom<Luck>("dies", "answer lost", "refused") }) },
), { minLength: 1, maxLength: 70, size: "max" });

const cloudRows = ({ store }: Computer) => store.read().workers.filter(({ cloud }) => cloud);

function close({ store, now }: Computer, { id }: Worker, wait: number) {
  store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((worker) => worker.id === id && worker.cloud && !worker.cloud.closing ? { ...worker, cloud: { ...worker.cloud, closing: { by: now() + wait } } } : worker) } }));
}

async function applyCloud(world: Computer, event: CloudEvent): Promise<void> {
  const { hosts, cloud } = world;
  switch (event.what) {
    case "cloud": {
      const session = pick(hosts.sessions.filter(({ host }) => host === "claude-cloud"), event.which);
      return session && cloud.act(session, event.does);
    }
    case "goes wrong": { const row = pick(cloudRows(world), event.which); return row && cloud.goesWrong(row, event.wrong); }
    case "lane moves": { const row = pick(cloudRows(world), event.which); return row && cloud.laneMoves(row); }
    case "close": { const row = pick(cloudRows(world).filter(occupies), event.which); return row && close(world, row, 300_000); }
    case "bad tick": {
      const { id } = await world.tick(event.crew);
      for (let calls = 0; calls < event.nth; calls++) await world.jobs.advance(id);
      if (event.luck === "dies") {
        const { call } = world.jobs.waiting().find((job) => job.id === id) ?? { call: "" };
        // A send is saved first. Its host lets the process die after that.
        return call.startsWith("send in") ? world.jobs.advance(id, "dies") : world.jobs.kill(id);
      }
      await world.jobs.advance(id, event.luck);
      return world.jobs.finish(id);
    }
    default: return apply(world, event);
  }
}

function wrong(world: Computer): string[] {
  const { store, cloud, hosts } = world, { claims } = store.read(), rows = cloudRows(world);
  const hasClaim = (session: string | undefined) => claims.some((claim) => claim.session === session);
  return [
    ...rows.filter((row) => occupies(row) && !hasClaim(row.session)).map(({ title }) => `${title} is in the cloud and lost its claim`),
    ...cloud.unsent().filter(({ by }) => !hasClaim(by)).map(({ task }) => `the claim went before the tick of ${task} was on the board`),
    ...cloud.ticks().filter(({ spec, phase, sha }) => !cloud.has(cloud.branches.get(laneOf(cloud.phaseOf({ spec, target: phase })))!, sha)).map(({ task, sha }) => `${task} is ticked with ${sha}, which is not on its branch`),
    ...rows.filter((row) => row.leftWhy === "finished its phase" && !cloud.phaseOf(row).done).map(({ title }) => `${title} ended as finished, and the board shows a task as open`),
    ...hosts.sessions.filter(({ host, told }) => host === "claude-cloud" && new Set(told).size < told.length).map(({ title }) => `${title} heard the same twice`),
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
  "a person was asked", "a message was lost and said again", "the last commits stayed on their own branch",
] as const;
