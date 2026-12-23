// Who gets the machine's next free slot. Crews stand in one line. The first ones are offered the free slots, and an offer
// nobody took in time goes to the next crew, so a crew that died can't hold up the others.

export interface Demand { crew: string; target: string }

export interface Place<D extends Demand> {
  demand: D;
  position: number;
  // A slot is kept for this crew until then.
  offeredUntil?: number;
}

export interface SlotQueue<D extends Demand> { places: readonly Place<D>[] }

export interface Line<D extends Demand> {
  // Slots without a worker, promised ones included.
  free: number;
  now: number;
  // Whether that crew still wants this and may have it.
  waits(demand: D): boolean;
}

const OFFER_MS = 45_000;

const stillStands = <D extends Demand>({ now, waits }: Line<D>) => ({ demand, offeredUntil }: Place<D>) =>
  waits(demand) && (offeredUntil === undefined || offeredUntil > now);

// Moves the line up and offers what is free. A crew has one place, and asking again keeps it.
export function advanceQueue<D extends Demand>(queue: SlotQueue<D>, line: Line<D>, asks?: D): SlotQueue<D> {
  const standing = queue.places.filter(stillStands(line));
  const known = standing.some(({ demand }) => demand.crew === asks?.crew);
  const places = !asks ? standing
    : known ? standing.map(place => place.demand.crew === asks.crew ? { ...place, demand: asks } : place)
      : [...standing, { demand: asks, position: (standing.at(-1)?.position ?? 0) + 1 }];
  const unoffered = places.filter(place => place.offeredUntil === undefined);
  const next = unoffered.slice(0, Math.max(0, line.free - (places.length - unoffered.length)));
  return { places: places.map(place => next.includes(place) ? { ...place, offeredUntil: line.now + OFFER_MS } : place) };
}
