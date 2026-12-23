import type { Attribution, BranchPush } from "../../plan/docs/branch-push";
import type { DeliveredPhase } from "../../plan/docs/delivery-doc";
import type { ReleaseRequest, SealedRelease } from "../../plan/docs/release-doc";
import type { Blocker, ReleaseContents } from "./release-contents";

export type PrSeen =
  | { kind: "none" }
  // Nobody could say. It decides nothing.
  | { kind: "unknown"; reason: string }
  | {
      kind: "read";
      number: number;
      state: "open" | "merged" | "closed";
      head: string;
      // Green and labelled for a person's review.
      held: boolean;
      // About exactly this head. `launched`: a worker was already started for it.
      review?: { kind: "changes"; id: number; launched: boolean } | { kind: "approved" };
      // Of a merged one: whether its head contains the sealed one.
      holdsSeal?: boolean | "unknown";
    };

export interface ReleaseSituation {
  release: ReleaseRequest;
  pr: PrSeen;
  // Origin's branch and what it would ship. Only read while there is no PR.
  tip?: string;
  contents?: ReleaseContents;
  // Saved moves of the branch.
  pushes: readonly BranchPush[];
  // Commits the overseer settled.
  attributed: readonly Attribution[];
  // A move of the branch is saved on this machine and not on the board yet.
  unsent: boolean;
  // The PR's worker holds its claim or was started and hasn't ended.
  sitter: boolean;
  // Phases the release needs that can't start, with what each waits for.
  stuck: ReadonlyMap<string, string>;
}

export type ReleaseStep =
  | { kind: "wait"; for: string }
  // `uncounted`: the merge is a fact, so the only way on is without counting the checked work as shipped.
  | { kind: "ask"; about: string; uncounted?: true }
  | { kind: "finish"; phases: string[] }
  | { kind: "seal" }
  | { kind: "unseal"; because: string }
  | { kind: "launch"; because: string; review?: number; approved?: true }
  | { kind: "save-number"; number: number }
  | { kind: "continue"; number: number }
  | { kind: "closed"; number: number }
  | { kind: "end" };

const WORKER_BUSY = "the PR's worker";

// What has to happen next for a request. A PR decides first: whatever the branch looks like, it exists.
export function releaseStep(situation: ReleaseSituation): ReleaseStep {
  const { release: { sealed }, pr } = situation;
  if (!sealed) return beforeSeal(situation);
  if (pr.kind === "unknown") return { kind: "wait", for: `GitHub, which hasn't said whether there is a PR (${pr.reason})` };
  return pr.kind === "read" ? withPr(situation, sealed, pr) : withoutPr(situation, sealed);
}

function beforeSeal({ release: { finish }, pr, contents, stuck }: ReleaseSituation): ReleaseStep {
  if (pr.kind === "read" && pr.state === "open") return { kind: "ask", about: `PR #${pr.number} is open from this branch, and this request didn't open it` };
  if (!contents) return { kind: "ask", about: "the spec has no shared branch to ship" };
  switch (contents.kind) {
    case "eligible":
      return { kind: "seal" };
    case "nothing-new":
      return { kind: "end" };
    case "reconcile":
      return { kind: "ask", about: contents.reason };
    case "blocked":
      return blockedStep(contents.by, finish, stuck);
  }
}

function blockedStep(by: readonly Blocker[], finish: readonly string[], stuck: ReadonlyMap<string, string>): ReleaseStep {
  const needed = [...new Set(by.filter(({ why }) => why === "unfinished" || why === "unmerged").map(({ phase }) => phase))];
  if (needed.toSorted().join() !== finish.toSorted().join()) return { kind: "finish", phases: needed };
  const question = by.find(({ why }) => why === "question");
  if (question) return { kind: "ask", about: `phase ${question.phase}: ${question.reason}` };
  const waiting = needed.filter((phase) => stuck.has(phase) && !by.some((each) => each.phase === phase && each.why === "writer"));
  if (waiting.length > 0) return { kind: "ask", about: `the release needs phase ${waiting.join(", ")}, which can't start: ${waiting.map((phase) => stuck.get(phase)).join("; ")}` };
  const writers = by.filter(({ why }) => why === "writer").map(({ phase }) => phase);
  const parts = [...(writers.length ? [`the handoff of phase ${writers.join(", ")}`] : []), ...(needed.length ? [`phase ${needed.join(", ")} to be finished on the branch`] : [])];
  return { kind: "wait", for: parts.join(" and ") };
}

function withoutPr(situation: ReleaseSituation, sealed: SealedRelease): ReleaseStep {
  const { release, tip, contents, unsent, sitter } = situation;
  if (release.pr !== undefined) return { kind: "ask", about: `GitHub doesn't know PR #${release.pr}` };
  if (sitter) return { kind: "wait", for: WORKER_BUSY };
  if (tip === undefined || !contents) return unsent ? UNSENT : { kind: "wait", for: "origin, which didn't show the branch" };
  if (!leadsTo(sealed, situation, tip)) return unsent ? UNSENT : { kind: "unseal", because: `the branch moved to ${tip.slice(0, 7)}` };
  if (contents.kind !== "eligible" || !samePhases(contents.phases, sealed.phases)) return { kind: "unseal", because: whyChanged(contents) };
  return { kind: "launch", because: "it is ready to be opened" };
}

const UNSENT: ReleaseStep = { kind: "wait", for: "a push that this machine hasn't put on the board yet" };

function withPr(situation: ReleaseSituation, sealed: SealedRelease, pr: Extract<PrSeen, { kind: "read" }>): ReleaseStep {
  const { release, unsent, sitter } = situation;
  const { number, state, head, held, review, holdsSeal } = pr;
  if (state === "merged") {
    if (holdsSeal === true) return { kind: "continue", number };
    if (holdsSeal === false) return { kind: "ask", uncounted: true, about: `PR #${number} merged at ${head.slice(0, 7)} without ${sealed.head.slice(0, 7)}, the checked work of phase ${sealed.phases.map(({ id }) => id).join(", ")}` };
    return { kind: "wait", for: `the commits of PR #${number}, to see what it merged` };
  }
  if (release.pr !== number) return { kind: "save-number", number };
  if (state === "closed") return { kind: "closed", number };
  if (sitter) return { kind: "wait", for: WORKER_BUSY };
  if (!leadsTo(sealed, situation, head)) return unsent ? UNSENT : { kind: "ask", about: `PR #${number} is at ${head}, and nobody recorded who moved it there from ${acceptedHeads(sealed, situation).at(-1)}` };
  if (review?.kind === "changes" && !review.launched) return { kind: "launch", because: "changes were requested", review: review.id };
  if (review?.kind === "approved") return { kind: "launch", because: "it was approved", approved: true };
  if (held) return { kind: "wait", for: review ? `the review. A worker was started for review ${review.id} and ended without a push, so this commit still has changes requested` : "the review" };
  return { kind: "launch", because: "nobody is on it" };
}

export type BranchMoves = Pick<ReleaseSituation, "pushes" | "attributed">;

// A tip still is what was sealed when only the PR's worker moved the branch since. An entry whose push never landed
// leads to a commit no tip is at.
export function leadsTo(sealed: Pick<SealedRelease, "head">, moves: BranchMoves, tip: string): boolean {
  return acceptedHeads(sealed, moves).includes(tip) || moves.attributed.some(({ commit, by }) => commit === tip && by === "sitter");
}

function acceptedHeads({ head }: Pick<SealedRelease, "head">, { pushes }: BranchMoves): string[] {
  const heads = [head];
  for (const at of heads) heads.push(...pushes.filter(({ from, to, by }) => by === "sitter" && from === at && !heads.includes(to)).map(({ to }) => to));
  return heads;
}

export function samePhases(a: readonly DeliveredPhase[], b: readonly DeliveredPhase[]): boolean {
  const key = (phases: readonly DeliveredPhase[]) => JSON.stringify(phases.map(({ id, tasks }) => [id, tasks.toSorted()]).toSorted());
  return key(a) === key(b);
}

function whyChanged(contents: ReleaseContents): string {
  if (contents.kind === "blocked") return contents.by.map(({ phase, reason }) => `phase ${phase}: ${reason}`).join("; ");
  return contents.kind === "reconcile" ? contents.reason : "what is finished changed";
}
