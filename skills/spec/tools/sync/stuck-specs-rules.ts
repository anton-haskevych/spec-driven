import type { GitStop } from "../plan/stored-answers";

// Specs that a settle could not judge or write: when one tries again, and when a person hears of it.

// GitHub, Git or the board gave no answer, or a release isn't over.
export const SOON = 5 * 60_000;
// Origin was asked for a commit and this clone still lacks it. It hardly ever comes without other news.
export const HOURLY = 60 * 60_000;
// Nothing stayed open. Only what nobody thought of is found then.
export const DAILY = 24 * 60 * 60_000;

export interface Stop {
  why: GitStop["why"] | "refused";
  // As Git or the board said it. No person reads this.
  raw: string;
}

export interface StuckSpec extends Stop {
  spec: string;
  // When the first try failed, whatever stopped it since.
  since: number;
  next: number;
  // The reasons somebody read already.
  told: Stop["why"][];
}

export const refusals = (refused: ReadonlyMap<string, string>): Map<string, Stop> => new Map([...refused].map(([spec, raw]) => [spec, { why: "refused", raw }]));

// The longer it lasts, the less often.
const pauseAfter = (lasted: number) => Math.min(HOURLY, Math.max(SOON, lasted));

// What is left of `before` after a settle that began at `now`. `withheld` are specs with a question nobody was allowed to ask.
export function stillStuck(before: readonly StuckSpec[], { stuck, withheld }: { stuck: ReadonlyMap<string, Stop>; withheld: ReadonlySet<string> }, now: number): StuckSpec[] {
  const known = new Map(before.map((row) => [row.spec, row]));
  const waiting = before.filter(({ spec }) => withheld.has(spec) && !stuck.has(spec));
  return [...waiting, ...[...stuck].map(([spec, stop]): StuckSpec => {
    const { since = now, told = [] } = known.get(spec) ?? {};
    return { ...stop, spec, since, next: now + pauseAfter(now - since), told };
  })];
}

// A time further ahead than any pause is from before the clock went back.
const isAhead = ({ next }: StuckSpec, now: number) => next > now && next <= now + HOURLY;

// Asking about these would cost the others their time. What the board refused costs none.
export const isPutOff = (row: StuckSpec, now: number): boolean => row.why !== "refused" && isAhead(row, now);

// Undefined: none of these is a reason to start one.
export function firstTry(rows: readonly StuckSpec[], now: number): number | undefined {
  const ahead = rows.filter((row) => isAhead(row, now)).map(({ next }) => next);
  return ahead.length ? Math.min(...ahead) : undefined;
}

// One bad moment heals by itself. And "trying again" has to be true.
export const isNews = (row: StuckSpec, now: number): boolean => isAhead(row, now) && row.next - row.since >= 2 * SOON && !row.told.includes(row.why);
