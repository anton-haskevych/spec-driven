import { sentForIn } from "../../crew/review-launches";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { readReleaseSituation, type ReleaseNow } from "../../crew/read-release-situation";
import { namePhases, releaseStepLines, type ReleaseLines } from "../../crew/release-step-lines";
import { releaseStep, type ReleaseStep } from "../../crew/rules/release-step";
import { defaultBranch } from "../../core/run";
import { deliveryBranch } from "../../plan/docs/pr-doc";
import { dropSeal, endRelease, finishFirst, savePrNumber, sealRelease } from "../../plan/ops/release";
import { recordPr } from "../../plan/pr-sync-send";
import { writeRelease } from "../../plan/write-release";
import { continueOwned } from "./continue";

export interface Advance {
  root: string;
  spec: string;
  store: RunFileStore;
  deps: CrewDeps;
  // Phases that can't start, with what each waits for.
  stuck?: ReadonlyMap<string, string>;
}

export interface Advanced extends ReleaseLines {
  // The board changed, so what was read before is old.
  wrote: boolean;
}

// These wait for somebody else, so the pass ends with them.
type Waiting = Extract<ReleaseStep, { kind: "wait" | "ask" | "launch" | "closed" }>;
type Doing = Exclude<ReleaseStep, Waiting>;
const isWaiting = (step: ReleaseStep): step is Waiting => ["wait", "ask", "launch", "closed"].includes(step.kind);

// Takes a requested release as far as it goes now. Every step is read and decided again after the one before it. For
// whoever holds the run's control, on a running run.
export async function advanceRelease({ root, spec, store, deps, stuck = new Map() }: Advance): Promise<Advanced> {
  const result: Advanced = { done: [], forYou: [], wrote: false };
  const taken = new Set<ReleaseStep["kind"]>();
  for (;;) {
    const read = await readReleaseSituation(root, spec, deps, { sentFor: sentForIn(store.read() ?? ""), stuck });
    if (!read.ok) return { ...result, forYou: [...result.forYou, `Release of ${spec} · can't tell where it stands: ${read.reason}. The next tick checks again.`] };
    if (!read.value) return result;
    const step = releaseStep(read.value.situation);
    if (isWaiting(step)) {
      const lines = releaseStepLines(spec, step, read.value.situation);
      return { ...result, done: [...result.done, ...lines.done], forYou: [...result.forYou, ...lines.forYou] };
    }
    // The same step twice settles nothing. The next tick looks again.
    if (taken.has(step.kind)) return result;
    taken.add(step.kind);
    const { problem, line, over } = await take({ root, spec, store, deps }, step, read.value);
    if (problem) return { ...result, forYou: [...result.forYou, `Release of ${spec} · ${problem}. The next tick tries again.`] };
    result.wrote = true;
    if (line) result.done.push(`Release of ${spec} · ${line}`);
    if (over) return result;
  }
}

interface Taken {
  problem?: string;
  line?: string;
  // Nothing more to do in this pass.
  over?: true;
}

async function take(at: Omit<Advance, "stuck">, step: Doing, now: ReleaseNow): Promise<Taken> {
  const { root, spec, deps } = at;
  const { release } = now.situation;
  const write = async (plan: Parameters<typeof writeRelease>[2], line: string, over?: true): Promise<Taken> => {
    const problem = await writeRelease(root, deps, plan);
    return problem ? { problem } : { line, ...(over && { over }) };
  };
  switch (step.kind) {
    case "finish":
      return write(finishFirst(spec, release.id, step.phases), step.phases.length ? `${namePhases(step.phases)} is finished first, because the shared branch needs it. Then the PR opens by itself.` : "nothing has to be finished first any more.");
    case "end":
      return write(endRelease(spec, release.id), "everything completed so far has already shipped. No PR is needed.", true);
    case "seal":
      return seal(at, now, write);
    case "unseal":
      return write(dropSeal(spec, release.id, release.sealed?.head ?? ""), `not ready after all: ${step.because}. The request stays.`, true);
    case "save-number":
      return { ...(await savePr(at, step.number, now)), line: `PR #${step.number} carries ${namePhases(release.sealed?.phases.map(({ id }) => id) ?? [])}.` };
    case "continue":
      return carryOn(at, step.number, now);
  }
}

function seal({ spec }: Omit<Advance, "stuck">, { plan, pinned, situation: { release, contents } }: ReleaseNow, write: (plan: Parameters<typeof writeRelease>[2], line: string) => Promise<Taken>): Promise<Taken> | Taken {
  const { specBranch } = plan.spec;
  if (!specBranch || !pinned || contents?.kind !== "eligible") return { problem: "the branch changed while it was checked" };
  const sealed = { branch: deliveryBranch(spec, specBranch), ...pinned, shipAlone: specBranch.shipAlone, phases: contents.phases };
  const left = contents.leftOut.length ? ` ${leftOutLine(contents.leftOut)}` : "";
  return write(sealRelease(spec, release.id, sealed), `${namePhases(contents.phases.map(({ id }) => id))} checked at ${pinned.head.slice(0, 7)}.${left}`);
}

function leftOutLine(phases: readonly string[]): string {
  const named = namePhases(phases);
  return `${named[0]?.toUpperCase()}${named.slice(1)} ${phases.length === 1 ? "stays out, and its" : "stay out, and their"} work is kept.`;
}

// The PR document gets what was sealed, also when whoever opened the PR stopped before saying so.
async function savePr({ root, spec, deps }: Omit<Advance, "stuck">, number: number, { plan, observed, situation: { release } }: ReleaseNow): Promise<Taken> {
  const { sealed } = release;
  const base = defaultBranch(root, deps.runner);
  if (!sealed || !observed || !base) return { problem: `PR #${number} can't be saved: the default branch or the seal is missing` };
  const [problem] = await recordPr(root, plan, observed, "crew release", deps, { number, base, head: sealed.head, phases: sealed.phases });
  const failed = problem ?? (release.pr === number ? undefined : await writeRelease(root, deps, savePrNumber(spec, release.id, number)));
  return failed ? { problem: failed } : {};
}

async function carryOn(at: Omit<Advance, "stuck">, number: number, now: ReleaseNow): Promise<Taken> {
  const { root, spec, store, deps } = at;
  const saved = await savePr(at, number, now);
  const next = await continueOwned(root, spec, store, store.read() ?? "", deps);
  if (next.kind === "held") return { problem: [`PR #${number} merged. The next branch isn't ready: ${next.text}`, saved.problem].filter(Boolean).join(". ") };
  const { sealed } = now.situation.release;
  const extra = now.observed?.headRefOid && now.observed.headRefOid !== sealed?.head ? ` It merged at ${now.observed.headRefOid.slice(0, 7)}, with commits added after the check at ${sealed?.head.slice(0, 7)}.` : "";
  const merged = `PR #${number} merged ${namePhases(sealed?.phases.map(({ id }) => id) ?? [])}.${extra}`;
  return { line: next.kind === "nothing-left" ? `${merged} Nothing is left to continue.` : `${merged} The next branch is ready.\n${next.text}`, over: true };
}
