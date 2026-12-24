import type { CardAttention } from "../cards/attention";
import type { Priority } from "../core/schedule";
import type { PrReview } from "../pr/checks/rollup";
import type { VerdictKind } from "../pr/checks/verdict";
import type { FocusBand } from "../core/spec-meta";
import type { SessionStatus } from "../sessions/live";
import type { SpecStage } from "./inputs";

export const BOARD_VERSION = 3;

export type Target = { workspace: string } | { newWorktree: string };

interface RowBase {
  spec: string;
  phase?: string;
  target?: Target;
  // ownerOf the spec: a name, INVALID_OWNER, or absent when nobody owns it.
  owner?: string;
}

// "remote": another machine's claim; `since` is when it was claimed.
export type SessionCell = { status: SessionStatus | "remote"; since: string } | { status: "closed" | "unknown" };

export interface PrCell {
  number: number;
  listed: boolean;
  draft?: boolean;
  failing?: number;
  pending?: number;
  passing?: number;
  // checksVerdict over the PR's checks; drives "merge" and "fix CI".
  verdict?: VerdictKind;
  state?: "merged" | "closed";
  // A live `pr-<group>` claim: a babysit session owns this PR until it merges.
  babysitting?: true;
  // Labelled hold-for-review: green and waiting for the user's review on GitHub.
  held?: true;
  review?: Exclude<PrReview, "review-required">;
}

export type FlightNext =
  | "executing"
  | "fix CI"
  | "merge"
  | "babysitting"
  | "awaiting review"
  | "approved"
  | "changes requested"
  | "ticked on branch, not merged"
  | "built, PR not opened"
  | "uncommitted";

// It is built in Claude's cloud. The tasks its board shows as done, and when something new was last seen of it here.
export interface CloudCell { done?: number; of?: number; lastPush?: string }

export interface FlightRow extends RowBase {
  cloud?: CloudCell;
  prGroup?: string;
  workspace?: string;
  // Further worktrees where the same phase is ticked.
  alsoIn?: string[];
  // The session name on the phase's claim.
  holder?: string;
  session?: SessionCell;
  // "unknown": gh couldn't list PRs.
  pr?: PrCell | "unknown";
  next: FlightNext;
}

// "review": a spec with phases that nobody has reviewed or started yet, or a stale one.
export type NextStep = "prep" | "create" | "review" | "execute";

export interface ReadyRow extends RowBase {
  next: NextStep;
  // The phase's title; for a row without a phase, the spec's title, else its name.
  title: string;
  // The spec's position in the FOCUS lane (1 = top); focus rows rank first.
  focus?: number;
  focusBand?: FocusBand;
  prGroup?: string;
  priority?: Priority;
  due?: string;
  overdue: boolean;
  updated?: string;
  unblocks: number;
  safe: boolean;
  // Ready only in this worktree, where the phases it needs are ticked but not merged.
  readyIn?: { workspace: string; needs: string[] };
  // The spec exists only on this branch.
  onlyOn?: string;
  sharesWith?: string[];
  // Crew candidates only, when no other safety check failed.
  coordination?: import("../graph/overlap").Overlap[];
  // `after <spec> <phase> (<session>)`: another session works in this row's tree.
  treeBusy?: string;
  // The spec's `stale:` text: its ready work is this one review row until a review re-plans it.
  stale?: string;
}

export interface BlockedRow extends RowBase {
  reasons: string[];
}

export type AttentionRow =
  | { kind: "overdue"; spec: string; phase?: string; due: string }
  | { kind: "deploy"; spec: string; phase: string; waiting: string[] }
  | { kind: "merge"; spec: string; phase?: string; prGroup?: string; pr: number }
  // A PR group whose phases are built and whose PR nobody opened.
  | { kind: "open-pr"; spec: string; prGroup?: string; phases: string[] }
  // Spec-branch mode stays on after its final PR closed. The person says whether to reopen it or go on without it.
  | { kind: "final-pr-closed"; spec: string; pr: number }
  | { kind: "fix"; spec: string; phase?: string; prGroup?: string; pr: number; failing: number }
  // A held PR: waiting for the user's review, approved (merge it), or sent back (relaunch execute).
  | { kind: "pr-review" | "pr-approved" | "pr-changes"; spec: string; phase?: string; prGroup?: string; pr: number }
  // Its session ended. `left`: what is only in its folder, so nothing gives the phase back by itself.
  | { kind: "claim"; spec: string; phase: string; holder: string; left?: string }
  | { kind: "remote-claim"; spec: string; phase: string; holder: string; since: string }
  // A live session holding claims has been idle since `since`: the user switches to it or takes it over.
  | { kind: "idle-claim"; spec: string; phases: string[]; session: string; since: string }
  // A phase parked on a question for the user (`phase park`); it leaves the ready lane until answered.
  | { kind: "question"; spec: string; phase: string; question: string; recommend?: string; since: string }
  // A tree holding commits or edits no remote has, quiet for hours: its latest session document says so.
  | { kind: "unsaved-work"; who: string; host: string; tree: string; ahead: number; edited: number; since: string; here: boolean }
  // The local default branch holds commits origin's doesn't: spec docs committed and never published.
  // `conflict`: origin moved and changed the same lines, so a push's sync refuses; resolve-docs lands it.
  | { kind: "main-ahead"; branch: string; commits: number; since: string; conflict?: boolean }
  // The main folder didn't follow main, because it would have changed these edited files.
  | { kind: "main-behind"; branch: string; commits: number; paths: string[] }
  // Merged worktrees by ancestry; `trees prune` also finds squash-merged ones by their PR's head.
  | { kind: "prune"; trees: number }
  // A card every covering phase of has merged (close it with evidence), or a done card with one still open.
  | CardAttention;

// What a focus spec is doing now: the first kind that applies, in this order.
export type FocusNow =
  | { kind: "flight"; phases: string[]; next: FlightNext[] }
  | { kind: "ready"; phases: string[]; step: NextStep }
  | { kind: "deploy"; phases: string[] }
  | { kind: "blocked"; reason: string }
  | { kind: "paused" }
  // Finished on base, but a PR its pr-opening.md links is still open.
  | { kind: "merging"; pr: number }
  | { kind: "none" };

// A session on this machine, in this repo. `sub` and `phase` come from a launch title naming the row's spec.
export interface FocusSession {
  label: string;
  sub?: string;
  phase?: string;
  status: SessionStatus;
  since: string;
}

export interface FocusClaim {
  phase: string;
  since: string;
}

// One person's remote claims and open PRs on a focus spec. This machine's sessions stay on the row: they are always mine.
export interface FocusWork {
  person: string;
  mine: boolean;
  claims: FocusClaim[];
  prs: PrCell[];
  // Sessions on another machine, from their documents; `phase` is what their claim holds.
  sessions?: FocusRemoteSession[];
}

export interface FocusRemoteSession {
  mode: string;
  host: string;
  tree: string;
  phase?: string;
  // When the session last wrote.
  since: string;
}

export interface FocusRow {
  spec: string;
  band: FocusBand;
  // 1-based place in the whole lane, kept when `--who` filters rows out.
  position: number;
  owner?: string;
  progress?: { done: number; total: number };
  stage?: SpecStage;
  due?: string;
  overdue: boolean;
  stale?: string;
  now: FocusNow;
  sessions: FocusSession[];
  work: FocusWork[];
  unattributedPrs: PrCell[];
}

export type OwnedNow = FocusNow | { kind: "finished"; status: string };

export interface OwnedSpec {
  spec: string;
  now: OwnedNow;
}

// A live claim; `host` names another machine, absent for this one.
export interface PersonClaim {
  spec: string;
  phase: string;
  since: string;
  host?: string;
  // It is worked on in Claude's cloud, whoever's computer started it.
  cloud?: true;
}

export interface PersonPr {
  branch: string;
  cell: PrCell;
}

export interface PersonSession extends FocusSession {
  spec?: string;
}

// `board --who`: one person across every spec. `sessions` only for me; `local`: --local skipped claims and PRs.
export interface PersonWork {
  person: string;
  mine: boolean;
  owns: OwnedSpec[];
  onNow: PersonClaim[];
  prs: PersonPr[];
  sessions?: PersonSession[];
  local?: true;
}

export type BaseMode ="fetched" | "offline" | "busy" | "local";

export interface Board {
  version: typeof BOARD_VERSION;
  repo: string;
  generatedAt: string;
  here: string;
  // runnerName, the configured git name: who "my" claims and PRs belong to. Absent when git has none.
  me?: string;
  // `--for me` with no runner name: the ready lane is everyone's, owners marked.
  who?: { unknown: true };
  people?: PersonWork[];
  mainCheckout?: string;
  base: { branch: string; sha: string; date: string; mode: BaseMode; reason?: string; readAt?: string };
  lanes: { focus: FocusRow[]; inFlight: FlightRow[]; ready: ReadyRow[]; blocked: BlockedRow[]; needsYou: AttentionRow[] };
  footer: {
    merged: number;
    unknownBase: number;
    unreadable: number;
    paused: number;
    backlog: number;
    duplicates: string[];
    prs?: string;
    // From when the PRs are, once GitHub stopped answering.
    prsNote?: string;
    sessions?: string;
    // When the files of the folder that waits longest were read. Absent while that is under a minute ago.
    foldersCheckedAt?: string;
    observation?: string[];
    // This repo's sessions on no focus row; only when the FOCUS lane has rows.
    otherSessions?: FocusSession[];
  };
}
