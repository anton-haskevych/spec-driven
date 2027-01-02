import type { BoardInputs } from "../../board/inputs";
import type { ReadNow } from "../../board/folder-look";
import type { ReadyRow } from "../../board/model";
import type { HeldClaim } from "../../claims/rules";
import type { Result } from "../../core/result";
import type { SpecState } from "../../core/spec-state";
import type { SpecNode } from "../../graph/nodes";
import type { Task } from "../../plan/docs/phase-doc";
import type { SpecLayout } from "../../pr/groups";
import type { QuestionRow } from "../../questions/list";
import type { LiveSession } from "../../sessions/live";

// The board and GitHub as one tick reads them, and what it tells.

export interface TickWorld {
  incomplete?: BoardInputs["incomplete"];
  previousCut?: import("../../plan/docs/spec-doc").SpecBranch;
  gap?: import("../../plan/previous-delivery").DeliveryGap;
  knownClaims?: BoardInputs["knownClaims"];
  prFailure?: string;
  // Merges a waiting phase needs that are proven, or that no settle has looked at yet. A board writes none of them.
  owedMerges?: BoardInputs["owedMerges"];
  handoffs?: ReadonlyMap<string, string>;
  joinedActivity?: BoardInputs["joinedActivity"];
  prs?: readonly import("../../pr/checks/rollup").PrRow[];
  plans?: import("../../plan/read-plans").PlanSource;
  sessions: Result<LiveSession[]>;
  claims: readonly HeldClaim[];
  ready: readonly ReadyRow[];
  nodes?: ReadonlyMap<string, SpecNode>;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  // A joined phase's tasks: they name the commits its work landed in.
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
  // Open questions of joined specs, from the record; parks of specs in files show as their phases leave ready.
  questions?: readonly QuestionRow[];
}

export interface TickBoards {
  world(spec?: string, refresh?: true): Promise<Result<TickWorld>>;
  lookup?(branch: string): import("../../pr/gh").PrLookup;
}

export interface Observation {
  // It confirms a look from then, so it is refused when nobody could read the remote since.
  after?: number;
  refresh?: true;
  spec?: string;
  readNow: ReadNow;
}

export type ObserveBoard = (asked: Observation) => Promise<Result<BoardInputs>>;

export interface Report {
  done: string[];
  forYou: string[];
}
