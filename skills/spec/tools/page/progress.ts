import type { PageCard, PagePhase } from "./model";

export interface ProgressCounts {
  live: number;
  done: number;
  merged: number;
  moving: number;
  code: number;
  noCode: number;
  unknown: number;
}

function counts(): ProgressCounts {
  return { live: 0, done: 0, merged: 0, moving: 0, code: 0, noCode: 0, unknown: 0 };
}

export function cardCounts(cards: readonly PageCard[]) {
  const result = counts();
  for (const { stage, work } of cards) {
    if (stage !== "todo") result[stage]++;
    else if (!work?.length) result.unknown++;
    else if (work.includes("code")) result.code++;
    else result.noCode++;
  }
  return result;
}

export function phaseCounts(phases: readonly PagePhase[]) {
  const result = counts();
  for (const { square, work } of phases) {
    if (square === "todo") result[work === "code" ? "code" : "noCode"]++;
    else if (square === "doing" || square === "built") result.moving++;
    else result[square]++;
  }
  return result;
}

const LABELS: Record<keyof ProgressCounts, string> = {
  live: "live", done: "done", merged: "merged", moving: "moving", code: "code", noCode: "no code", unknown: "unclassified",
};

export function parts(counts: ProgressCounts) {
  return (Object.keys(LABELS) as (keyof ProgressCounts)[]).flatMap(kind =>
    counts[kind] ? [{ kind, count: counts[kind], text: counts[kind] + " " + LABELS[kind] }] : []);
}
