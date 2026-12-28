import type { Result } from "../core/result";
import type { PendingBoardChange } from "./board";

// What closing a session depends on, as it was read. A read that failed is said, and never taken for "nothing".

export type PrFact =
  | { kind: "failed"; reason: string }
  | { kind: "none"; branch: string; group?: { openPhases: string[]; shipped?: boolean } }
  | { kind: "found"; branch: string; number: number; state: "open" | "merged" | "closed"; base: string; codeAfterMerge: Result<boolean> };

// A phase, or a PR, that this session has or gave back.
export interface WorkedPhase {
  id: string;
  isHeld: boolean;
  isPr: boolean;
  // Nothing is left to do, and nobody is asked anything.
  isDone: boolean;
  tasks: { done: number; total: number };
  hasNote: boolean;
}

export interface CloseFacts {
  spec: string;
  specDir: string;
  // More documents that are this session's, as it named them.
  also: readonly string[];
  branch: string;
  defaultBranch: string;
  place: "main" | "branch" | "lane";
  docs: "main" | "branch";
  uncommitted: Result<string[]>;
  // Whether sending the documents got no answer or was stopped.
  unfinishedSave: Result<boolean>;
  remote: RemoteFacts | Away;
}

// Nobody here has seen it yet, so nothing that needs it is judged.
export interface Away { kind: "offline" | "unreadable"; reason: string }

export interface RemoteFacts {
  kind: "read";
  // When origin was last looked at. Everything here is from then.
  readAt: number;
  board: Result<PendingBoardChange | undefined>;
  // `held`: which of them holds a key, in words. `journals`: on the default branch only these wait, and they may stay.
  // `leaves`: the newest of them, when the sender brings them all to their branch.
  unpushed: Result<{ commits: number; code: string[]; leaves?: string; held?: string; journals?: string[] }>;
  // Not for the main folder, and not when documents stay on their branch.
  publishing?: string[];
  pendingDocs?: Result<string[]>;
  // `isMergedUp`: it has everything its shared branch has.
  lane?: Result<{ specBranch: string; mergedBack: boolean; isMergedUp: boolean }>;
  // Every phase of this folder's branch is finished and its commits are where their PR or shared branch is.
  isFolderDone: boolean;
  pr?: PrFact;
  worked: Result<WorkedPhase[]>;
  // Whether the spec's plan is on the board.
  isJoined: boolean;
  // What this session has of other specs.
  elsewhere: { spec: string; phase: string }[];
  // Errors in the spec's documents, and between them and the board.
  doctor: string[];
  // What the spec's status should be by now. Absent: it is right, or nobody but a person can say.
  followUps?: string[];
  statusDue?: "active" | "done";
}
