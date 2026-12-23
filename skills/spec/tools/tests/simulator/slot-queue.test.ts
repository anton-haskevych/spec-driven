import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { advanceQueue, roomFor, type SlotQueue } from "../../crew/rules/slot-queue";
import { holdsInEveryOrder } from "./random-orders";

const SLOTS = 3, OFFER_LASTS = 45_000;
type Want = { crew: string; target: string };
interface Step { what: "ask" | "take" | "finish" | "die" | "wait"; crew: string; seconds: number }

const step: fc.Arbitrary<Step> = fc.record({
  what: fc.constantFrom("ask", "ask", "ask", "take", "finish", "die", "wait"),
  crew: fc.constantFrom("a", "b", "c", "d", "e"),
  seconds: fc.constantFrom(1, 20, 45, 60),
});

// Crews that ask, take what they are offered, die and come back. Who asked first and until when an offer counts is
// written down here, apart from the queue.
function crewsInLine() {
  let queue: SlotQueue<Want> = { tail: 0, places: [] };
  let now = 0, busy = 0;
  let asked: string[] = [];
  const dead = new Set<string>(), offerEnds = new Map<string, number>();
  const world = () => ({ free: SLOTS - busy, now, waits: ({ crew }: Want) => !dead.has(crew) });
  const leave = (crew: string) => { asked = asked.filter((other) => other !== crew); offerEnds.delete(crew); };
  const offers = () => queue.places.filter(({ offeredUntil }) => offeredUntil !== undefined).map(({ demand }) => demand.crew);
  const events: Record<Step["what"], (crew: string, seconds: number) => void> = {
    ask(crew) {
      dead.delete(crew);
      if (!asked.includes(crew)) asked.push(crew);
      queue = advanceQueue(queue, world(), { crew, target: "t" });
    },
    take(crew) {
      if (!offerEnds.has(crew)) return;
      busy++;
      leave(crew);
      queue = { ...queue, places: queue.places.filter(({ demand }) => demand.crew !== crew) };
    },
    finish() { busy = Math.max(0, busy - 1); },
    die(crew) { dead.add(crew); leave(crew); },
    wait(_, seconds) {
      now += seconds * 1000;
      for (const [crew, until] of offerEnds) if (until <= now) leave(crew);
    },
  };
  return ({ what, crew, seconds }: Step) => {
    events[what](crew, seconds);
    const told = asked.filter((each) => roomFor(queue.places, world(), each).available > 0);
    queue = advanceQueue(queue, world());
    for (const each of offers()) if (!offerEnds.has(each)) offerEnds.set(each, now + OFFER_LASTS);
    return { asked, busy, told, offers: offers(), places: queue.places.map(({ demand }) => demand.crew) };
  };
}

test("free slots go to crews in the order they asked, and none stays empty while a crew waits", async () => {
  await holdsInEveryOrder(fc.array(step, { maxLength: 60, size: "max" }), (steps) => {
    const after = crewsInLine();
    for (const each of steps) {
      const { asked, told, places, offers, busy } = after(each);
      expect(places, "one place each, in the order they asked").toEqual(asked);
      expect(offers, "the first in line come first, up to the free slots").toEqual(asked.slice(0, SLOTS - busy));
      expect(told, "a crew that asks for its room hears the same").toEqual(offers);
    }
  }, 1500);
});
