import type { CardAttention } from "../cards/attention";

export type AttentionRow =
  | { kind: "overdue"; spec: string; phase?: string; due: string }
  | { kind: "deploy"; spec: string; phase: string; waiting: string[]; details?: string[] }
  | { kind: "merge"; spec: string; phase?: string; prGroup?: string; pr: number }
  | { kind: "open-pr"; spec: string; prGroup?: string; phases: string[] }
  // Spec-branch mode stays on after its final PR closed. The person says whether to reopen it or go on without it.
  | { kind: "final-pr-closed"; spec: string; pr: number }
  | { kind: "fix"; spec: string; phase?: string; prGroup?: string; pr: number; failing: number }
  | { kind: "pr-review" | "pr-approved" | "pr-changes"; spec: string; phase?: string; prGroup?: string; pr: number }
  // Its session ended. `left`: what is only in its folder, so nothing gives the phase back by itself.
  | { kind: "claim"; spec: string; phase: string; holder: string; left?: string }
  | { kind: "remote-claim"; spec: string; phase: string; holder: string; since: string }
  | { kind: "idle-claim"; spec: string; phases: string[]; session: string; since: string }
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
  | CardAttention;
