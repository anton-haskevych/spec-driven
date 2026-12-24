// What the overseer of a crew has heard. So nothing is told twice, and what another process found out isn't lost.
export interface Heard {
  // Whoever took the crew over hears again what is still open.
  by: string;
  // Workers that left, as `leftMark` names them.
  left: readonly string[];
  // Digests of what waits for its answer.
  open: readonly string[];
  reviews?: string;
  // The last standstill it heard of, as `standstillMark` names it.
  stood?: string;
  // One it has not heard of, as its wait says it.
  standstill?: string;
  // Something waits that it has not heard yet.
  news?: true;
  // When it looked itself the last time.
  at?: number;
  // What was found while it didn't look, and is said for one time only.
  unsaid?: readonly string[];
  // A start found no slot, or nobody knows what came of it. So another look is worth it although nothing changed.
  retry?: true;
}

export interface Findings {
  by: string;
  // Not the overseer's own look. It can say nothing to the overseer, only leave a note that there is something to hear.
  background: boolean;
  left: readonly string[];
  open: readonly string[];
  reviews?: string;
  standstill?: { mark: string; line: string };
  retry: boolean;
  now: number;
  once?: readonly string[];
}

export interface Hearing {
  heard: Heard;
  // Of `open`, what it hears now for the first time.
  fresh: ReadonlySet<string>;
  reviewsChanged: boolean;
}

export function hear(before: Heard | undefined, { by, background, left, open, reviews, standstill, retry, now, once = [] }: Findings): Hearing {
  const own = before?.by === by ? before : undefined;
  const known = new Set(own?.open);
  const fresh = new Set(open.filter((each) => !known.has(each)));
  const reviewsChanged = before?.reviews !== reviews;
  const told = background ? { left: before?.left ?? [], open: open.filter((each) => known.has(each)), reviews: before?.reviews } : { left, open, reviews };
  const { reviews: seen, ...rest } = told;
  const stood = background ? own?.stood : standstill?.mark ?? own?.stood;
  const unheard = standstill && standstill.mark !== stood ? standstill.line : undefined;
  const unsaid = background ? [...new Set([...before?.unsaid ?? [], ...once])] : [], at = background ? before?.at : now;
  const news = background && (once.length > 0 || fresh.size > 0 || reviewsChanged || unheard !== undefined);
  return { heard: { by, ...rest, ...(seen !== undefined && { reviews: seen }), ...(stood !== undefined && { stood }), ...(unheard !== undefined && { standstill: unheard }), ...(news && { news }), ...(retry && { retry }), ...(at !== undefined && { at }), ...(unsaid.length && { unsaid }) }, fresh, reviewsChanged };
}

// A worker can come back and leave once more.
export const leftMark = ({ id, leftAt = 0 }: { id: string; leftAt?: number }): string => `${id}@${leftAt}`;
