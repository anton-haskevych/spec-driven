import type { ImportEvidence } from "../record/import-history";
import type { BacklogItem } from "../backlog/items";
import type { ClaimRow } from "../claims/claim-row";
import type { OwedMerge } from "../plan/merge-proof";
import type { HeldClaim } from "../claims/rules";
import type { Result } from "../core/result";
import type { PrRow } from "../pr/checks/rollup";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { LiveSession } from "../sessions/live";
import type { SessionDoc } from "../sessions/session-doc";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import type { PlanSource } from "../plan/read-plans";
import type { PhaseActivity } from "./activity";
import type { MainAhead } from "./main-ahead";
import type { MainBehind } from "./main-behind";
import type { AnySpec } from "../core/spec-docs";
import type { SpecFolder } from "../core/spec-folders";

export type { HeldClaim };

export interface BaseRef {
  branch: string;
  sha: string;
  date: string;
  fetch: Result<void> | "local";
  // The hub's, and the last look at the remote went well. Enough to show, whatever its age. A start goes by `fetch`.
  isCurrent?: boolean;
  // When what the remote said was read. Absent: just now, or never (`fetch`).
  readAt?: string;
}

export const isBaseGoodToShow = ({ fetch, isCurrent }: BaseRef): boolean => fetch !== "local" && (fetch.ok || isCurrent === true);

export type SpecStage = "prep" | "create";

// A live worktree's own view of the specs it changed. `branchOnly` holds the nodes of specs base lacks.
export interface WorkspaceView {
  path: string;
  branch?: string;
  isMain: boolean;
  states: ReadonlyMap<string, SpecState<SpecFolder>>;
  branchOnly: ReadonlyMap<string, SpecNode>;
}

export interface BoardInputs {
  incomplete?: readonly import("../workspaces/scan").IncompleteFolder[];
  // Every claim of the project, as the hub had it. Absent: nobody has read them.
  knownClaims?: readonly ClaimRow[];
  repo: string;
  currentPath: string;
  base: BaseRef;
  nodes: ReadonlyMap<string, SpecNode>;
  states: ReadonlyMap<string, SpecState<AnySpec>>;
  stages: ReadonlyMap<string, SpecStage>;
  // Read once per command: joined specs come from the record, the rest from files.
  plans: PlanSource;
  // Joined specs' phases in progress, from task evidence; phaseActivity merges it.
  joinedActivity: ReadonlyMap<string, PhaseActivity>;
  workspaces: readonly WorkspaceView[];
  // Every `git worktree list` path, live or not: sessions are scoped to this repo by these.
  worktreePaths: readonly string[];
  counts: { merged: number; unknownBase: number; unreadable: number; duplicates: string[] };
  backlogCount: number;
  cardFiles?: { files: BacklogItem[]; evidence?: ReadonlyMap<string, ImportEvidence>; boardOn: boolean; projectDir: string };
  // "local": --local skipped the source.
  sessions: Result<LiveSession[]> | "local";
  claims: readonly HeldClaim[];
  prs: Result<PrRow[]> | "local";
  // From when the PRs are, once GitHub stopped answering.
  prsNote?: string;
  // Spec → its PR documents as GitHub has them now; only specs on layout 2.
  prDocs: ReadonlyMap<string, readonly PrDoc[]>;
  // Merged PRs that are proven, or that no settle has looked at yet, and not written on their phases.
  owedMerges?: readonly OwedMerge[];
  // Spec → PR numbers its pr-opening.md links, oldest first.
  prLinks: ReadonlyMap<string, readonly number[]>;
  // Session documents from the record, newest write first; empty with the board off.
  sessionDocs: readonly SessionDoc[];
  // This machine's name as session documents carry it: another host's sessions are the other machine's.
  thisHost: string;
  // Commits on the local default branch that origin's lacks; absent when there are none.
  mainAhead?: MainAhead;
  // Edits that keep the main folder from following main.
  mainBehind?: MainBehind;
  // When the files of the folder that waits longest were read.
  oldestCheck?: number;
  ownSessionId?: string;
}
