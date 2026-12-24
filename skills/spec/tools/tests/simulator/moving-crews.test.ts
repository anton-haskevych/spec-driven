import { expect, test } from "bun:test";
import { pause, handOff, takeOver } from "../../crew/rules/takeover";
import { hubFolder } from "../hub-fixture";
import { computer, type Computer } from "./computer";
import { crewsInHub } from "./crews-in-hub";
import { chatsStarted, MOMENTS, movingCrews, movingEvents, type MovingEvent } from "./moving-crews";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { ALPHA } from "./story";

type Step = MovingEvent | { what: "everything answers" };

async function playMoving(world: Computer, steps: readonly MovingEvent[], reached?: Set<string>): Promise<void> {
  const crews = movingCrews(world), problems: string[] = [];
  await play<Step>(world, [...steps, { what: "everything answers" }], {
    async apply(_, step) { if (step.what === "everything answers") problems.push(...await crews.movesOnceMore()); else await crews.happens(step); },
    wrong: () => [...problems, ...crews.wrong()],
  }, reached);
}

test("whatever happens while crews move, one chat directs each, a pause stays, no message gets lost and the crew can move again", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(movingEvents, (steps) => playMoving(computer(), steps, reached), 150);
  if (sameOrdersEveryTime) expect(MOMENTS.filter((moment) => !reached.has(moment))).toEqual([]);
}, LONG_SEARCH_MS);

test("the hub's tables hold the same", async () => {
  await holdsInEveryOrder(movingEvents, async (steps) => {
    using home = hubFolder();
    await playMoving(computer(crewsInHub(home.open())), steps);
  }, 4, { shortest: false });
}, LONG_SEARCH_MS);

// Reproduced on 2.99.0: the pause was dropped, the crew ran on, and the new overseer could neither pause nor hand off.
test("the lost pause: a pause that meets the move stays, and the new overseer can pause and hand off", async () => {
  for (const isPausedFirst of [true, false]) {
    const world = computer(), crews = movingCrews(world), { jobs, store } = world;
    await jobs.finish((await crews.rotateOnce(ALPHA)).id);
    const [chat] = chatsStarted(world, "alpha");
    const taking = await crews.startedTakesOver(chat!);
    if (isPausedFirst) world.editRun(ALPHA, pause);
    await jobs.finish(taking.id);
    if (!isPausedFirst) world.editRun(ALPHA, pause);
    expect(crews.runOf(ALPHA)).toMatchObject({ state: "paused", overseer: chat!.id });
    await jobs.finish((await world.tick(ALPHA)).id);
    expect(store.read().workers.filter(({ run }) => run === ALPHA)).toEqual([]);
    expect(world.editRun(ALPHA, pause).ok).toBeTrue();
    expect(world.editRun(ALPHA, (run) => handOff(run, chat!.id)).ok).toBeTrue();
  }
});

test("an older version takes the crew over while a chat is on its way: that chat is refused, and the new overseer can move the crew", async () => {
  const world = computer(), crews = movingCrews(world), { jobs } = world;
  await jobs.finish((await crews.rotateOnce(ALPHA)).id);
  const [late] = chatsStarted(world, "alpha");
  world.editRun(ALPHA, (run) => takeOver(run, { by: "older", asked: true, overseer: { kind: "running" } }));
  await jobs.finish((await crews.startedTakesOver(late!)).id);
  expect(crews.runOf(ALPHA).overseer).toBe("older");
  await jobs.finish((await crews.rotateOnce(ALPHA)).id);
  const next = chatsStarted(world, "alpha").at(-1)!;
  await jobs.finish((await crews.startedTakesOver(next)).id);
  expect(crews.runOf(ALPHA).overseer).toBe(next.id);
});
