import { rowKey } from "../../core/row-key";
import { occupies, type Worker } from "./crews";

// Where a crew builds a phase it chose by itself: in Claude's cloud, on this computer, or nowhere yet. The cloud goes first.
// That keeps the number a person gave busy, and the slots here for what can't go.

export interface Room { here: number; cloud: number }

export type Place = keyof Room;

// Why the crew doesn't send a phase there by itself. A person still can. `unlessFull`: only while there is a place here.
export interface Stay { why: string; unlessFull?: true }

export function placeFor(room: Room, stay: Stay | undefined): Place | undefined {
  const order: Place[] = !stay ? ["cloud", "here"] : stay.unlessFull ? ["here", "cloud"] : ["here"];
  return order.find((place) => room[place] > 0);
}

// `rows`: everybody who was on the phase, oldest first, of whatever crew.
export function stayAfter(rows: readonly Worker[]): Stay | undefined {
  const gone = rows.filter((worker) => !occupies(worker)), last = gone.at(-1);
  if (gone.some(({ cloud, state, sentAt }) => cloud && state === "withdrawn" && sentAt !== undefined)) return { why: "its start in the cloud came to nothing" };
  if (gone.some(({ cloud }) => cloud?.leaves?.why === "silent")) return { why: "it went quiet in the cloud" };
  if (gone.some(({ cloud }) => cloud?.leaves?.why === "back")) return { why: "it was brought back" };
  const worked = gone.findLast(({ state }) => state !== "withdrawn");
  if (worked && !worked.cloud) return { why: "it was begun here" };
  // Nothing was sent, so nothing is lost by another try. It just may not keep the phase from starting at all.
  return last?.cloud && last.state === "withdrawn" ? { why: "it could not be sent to the cloud", unlessFull: true } : undefined;
}

export interface Placing {
  // Whether there is a place for it now. One that has to stay and finds none is remembered.
  fits(work: Key): boolean;
  take(work: Key): void;
  placeOf(work: Key): Place | undefined;
  // From now on there is this much.
  open(room: Room): void;
  hasRoom(): boolean;
  // What waits for a place here, although there is one in the cloud.
  waiting(): readonly { work: Key; why: string }[];
}

interface Key { spec: string; phase: string }

export function placing(first: Room, stayOf: (work: Key) => Stay | undefined): Placing {
  const taken = new Map<string, Place>(), stays = new Map<string, { work: Key; why: string }>();
  let room = first;
  return {
    fits(work) {
      const stay = stayOf(work), place = placeFor(room, stay);
      if (!place && stay) stays.set(rowKey(work), { work, why: stay.why });
      return place !== undefined;
    },
    take(work) {
      const place = placeFor(room, stayOf(work));
      if (!place) return;
      taken.set(rowKey(work), place);
      room = { ...room, [place]: room[place] - 1 };
    },
    placeOf: (work) => taken.get(rowKey(work)),
    open(now) { room = now; },
    hasRoom: () => room.here > 0 || room.cloud > 0,
    waiting: () => [...stays.values()],
  };
}

// Those for the cloud first: they wait for no slot, and whoever waits ends the starts after it. What could not start leaves
// its place to the next in the queue.
export function* startOrder<Work extends Key>(first: readonly Work[], queue: Iterator<Work, void>, places: Placing, roomNow: () => Room): Generator<{ work: Work; place: Place }> {
  for (const place of ["cloud", "here"] as const) for (const work of first) if (places.placeOf(work) === place) yield { work, place };
  for (places.open(roomNow()); places.hasRoom(); places.open(roomNow())) {
    const next = queue.next();
    if (next.done) return;
    const place = places.placeOf(next.value);
    if (place) yield { work: next.value, place };
  }
}
