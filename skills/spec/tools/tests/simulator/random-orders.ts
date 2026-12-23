import * as fc from "fast-check";

// `verify` tries the same orders every time, so an unrelated change never fails by luck and a rerun can't hide a bug.
// CI adds new ones through SIM_SEED. A failure prints its seed, its path and the shortest steps.
const SEED = 20261223;
export const sameOrdersEveryTime = !process.env.SIM_SEED;

// A long search is a fixed amount of work, and a small CI machine takes several times as long for it.
export const LONG_SEARCH_MS = 30_000;

export async function holdsInEveryOrder<Steps>(steps: fc.Arbitrary<Steps>, holds: (steps: Steps) => void | Promise<void>, runs: number, { shortest = true } = {}): Promise<void> {
  await fc.assert(fc.asyncProperty(steps, async (given) => { await holds(given); }), { seed: Number(process.env.SIM_SEED) || SEED, numRuns: runs, endOnFailure: !shortest });
}
