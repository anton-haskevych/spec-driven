import type { CrewDeps } from "../../crew/deps";
import { readReleaseSituation, type ReleaseNow } from "../../crew/read-release-situation";
import { namePhases, releaseStepLines, type ReleaseLines } from "../../crew/release-step-lines";
import { releaseStep, type ReleaseStep } from "../../crew/rules/release-step";
import { defaultBranch } from "../../sync/default-branch";
import { deliveryBranch } from "../../plan/docs/pr-doc";
import { dropSeal, endRelease, finishFirst, savePrNumber, sealRelease } from "../../plan/ops/release";
import { recordPr } from "../../plan/pr-sync-send";
import { writeRelease } from "../../plan/write-release";
import { continueOwned } from "./continue";
import { whileRunning, type ReleasingCrew } from "./releasing-crew";
import { eligibility } from "./continuation-plan";

export interface Advance {
  root: string;
  spec: string;
  crew(): ReleasingCrew;
  deps: CrewDeps;
  // Phases that can't start, with what each waits for.
  stuck?: ReadonlyMap<string, string>;
}

export interface Advanced extends ReleaseLines {
  needsRefresh: boolean;
}

// These wait for somebody else, so the pass ends with them.
type Waiting = Extract<ReleaseStep, { kind: "wait" | "ask" | "launch" | "closed" }>;
type Doing = Exclude<ReleaseStep, Waiting>;
const isWaiting = (step: ReleaseStep): step is Waiting => ["wait", "ask", "launch", "closed"].includes(step.kind);

// Takes a requested release as far as it goes now. Every step is read and decided again after the one before it. For the
// overseer of a running crew.
export async function advanceRelease({ root, spec, crew, deps, stuck = new Map() }: Advance): Promise<Advanced> {
  const result: Advanced = { done: [], forYou: [], needsRefresh: false };
  const taken = new Set<ReleaseStep["kind"]>();
  for (;;) {
    const read = await readReleaseSituation(root, spec, deps, { sentFor: crew().sentFor, stuck });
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
    const owner = crew();
    const stopped = eligibility(read.value.plan, owner);
    if (stopped) return { ...result, forYou: [`Release of ${spec} · ${stopped}`] };
    result.needsRefresh = true;
    const outcome = await take({ root, spec, crew, deps: whileRunning(deps, owner) }, step, read.value);
    if ("problem" in outcome) return { ...result, forYou: [...result.forYou, `Release of ${spec} · ${outcome.problem}`] };
    result.done.push(`Release of ${spec} · ${outcome.line}`);
    if (outcome.over) return result;
  }
}

type Taken = { problem: string } | { line: string; over?: true };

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
    case "save-number": {
      const problem = await savePr(at, step.number, now);
      return problem ? { problem } : { line: `PR #${step.number} carries ${namePhases(release.sealed?.phases.map(({ id }) => id) ?? [])}.` };
    }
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
async function savePr({ root, spec, deps }: Omit<Advance, "stuck">, number: number, { plan, observed, situation: { release } }: ReleaseNow): Promise<string | undefined> {
  const { sealed } = release;
  const base = defaultBranch(root, deps.runner);
  if (!sealed || !observed || !base) return `PR #${number} can't be saved: the default branch or the seal is missing`;
  const notes = await recordPr(root, plan, observed, "crew release", deps, { number, base, head: sealed.head, phases: sealed.phases });
  if (notes.length) return notes.join(". ");
  return release.pr === number ? undefined : writeRelease(root, deps, savePrNumber(spec, release.id, number));
}

async function carryOn(at: Omit<Advance, "stuck">, number: number, now: ReleaseNow): Promise<Taken> {
  const { root, spec, crew, deps } = at;
  const { observed, situation: { release } } = now;
  const { sealed } = release;
  if (!sealed || !observed || observed.state !== "merged" || observed.number !== number || observed.branch !== sealed.branch
    || observed.fork || !observed.headRefOid || !observed.mergedSha)
    return { problem: `Check the merge and head of PR #${number} before continuing.` };
  const saved = await savePr(at, number, now);
  const previous = now.plan.spec.specBranch?.cutFrom;
  const next = await continueOwned(root, spec, crew(), deps, { observed, release: release.id, ...(previous && { previous }) });
  if (next.kind === "held") {
    const text = next.action === "wait" ? `Waiting for ${next.text}. Keep supervising. Recheck on the next crew tick.` : next.text;
    return { problem: [`PR #${number} merged. The next branch isn't ready: ${text}`, saved].filter(Boolean).join(". ") };
  }
  const extra = observed.headRefOid !== sealed.head ? ` It merged at ${observed.headRefOid.slice(0, 7)}, with commits added after the check at ${sealed.head.slice(0, 7)}.` : "";
  const merged = `PR #${number} merged ${namePhases(sealed.phases.map(({ id }) => id))}.${extra}`;
  return { line: next.kind === "nothing-left" ? `${merged} Nothing is left to continue.` : `${merged} The next branch is ready.\n${next.text}`, over: true };
}
