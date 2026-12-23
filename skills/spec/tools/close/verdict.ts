import { previewPaths } from "../core/preview-paths";
import type { Result } from "../core/result";
import type { PendingBoardChange } from "./board";
import { splitUncommitted } from "./paths";

export type Origin = { kind: "fresh" } | { kind: "slow" | "offline"; reason: string };

export type PrFact =
  | { kind: "failed"; reason: string }
  | { kind: "none"; branch: string; group?: { openPhases: string[]; shipped?: boolean } }
  | { kind: "found"; branch: string; number: number; state: "open" | "merged" | "closed"; base: string; codeAfterMerge: Result<boolean> };

export interface CloseFacts {
  spec: string;
  specDir: string;
  also: readonly string[];
  branch: string;
  defaultBranch: string;
  place: "main" | "branch" | "lane";
  docs: "main" | "branch";
  origin: Origin;
  board: Result<PendingBoardChange | undefined>;
  uncommitted: Result<string[]>;
  unpushed: Result<{ commits: number; code: string[] }>;
  pendingDocs?: Result<string[]>;
  lane?: Result<{ specBranch: string; mergedBack: boolean }>;
  pr?: PrFact;
}

export type BlockerCode =
  | "unreadable"
  | "dirty-docs"
  | "dirty-code"
  | "offline"
  | "slow"
  | "code-on-main"
  | "unpushed"
  | "pending-docs"
  | "pending-board"
  | "not-merged-back"
  | "pr-closed"
  | "pr-base"
  | "code-after-merge"
  | "pr-not-opened"
  | "no-pr-group";

export interface CloseBlocker {
  code: BlockerCode;
  thing: string;
  next: string;
}

export type CloseVerdict =
  | { kind: "main" }
  | { kind: "pr"; branch: string; pr: number }
  | { kind: "unopened"; branch: string; opensAfter: string[] }
  | { kind: "blocked"; blocker: CloseBlocker };

type Rule = (facts: CloseFacts) => CloseBlocker | undefined;

// First match wins. A merged PR excuses nothing here: the gather already counts its head as on a remote.
const RULES: readonly Rule[] = [
  (f) => unreadable(f.uncommitted, "what's uncommitted"),
  (f) => dirtyDocs(f),
  (f) => dirtyCode(f),
  (f) => originDown(f.origin),
  (f) => unreadable(f.board, "the board or its pending changes"),
  (f) => pendingBoard(f),
  (f) => unreadable(f.unpushed, "which commits are on the remote"),
  (f) => unpushed(f),
  (f) => unreadable(f.pendingDocs, "which spec docs are on main"),
  (f) => pendingDocs(f),
  (f) => unreadable(f.lane, "the lane's spec branch"),
  (f) => notMergedBack(f),
  (f) => (f.pr?.kind === "failed" ? blocker("unreadable", `I can't ask GitHub about the PR (${f.pr.reason})`, "say if I should retry once it answers") : undefined),
  (f) => prProblem(f),
  (f) => noPr(f),
];

export function closeVerdict(facts: CloseFacts): CloseVerdict {
  for (const rule of RULES) {
    const found = rule(facts);
    if (found) return { kind: "blocked", blocker: found };
  }
  return safeVerdict(facts);
}

function safeVerdict({ place, pr }: CloseFacts): CloseVerdict {
  if (place === "main" || pr === undefined || pr.kind === "failed") return { kind: "main" };
  if (pr.kind === "none") return { kind: "unopened", branch: pr.branch, opensAfter: pr.group?.openPhases ?? [] };
  return pr.state === "merged" ? { kind: "main" } : { kind: "pr", branch: pr.branch, pr: pr.number };
}

function blocker(code: BlockerCode, thing: string, next: string): CloseBlocker {
  return { code, thing, next };
}

function unreadable(fact: Result<unknown> | undefined, what: string): CloseBlocker | undefined {
  return fact && !fact.ok ? blocker("unreadable", `I can't read ${what} (${fact.reason})`, "looking into it before I say it's safe") : undefined;
}

function dirtyDocs(f: CloseFacts): CloseBlocker | undefined {
  const { mine } = splitUncommitted(f.uncommitted.ok ? f.uncommitted.value : [], f.specDir, f.also);
  if (mine.length === 0) return undefined;
  return blocker("dirty-docs", `${f.spec}'s docs aren't committed (${previewPaths(mine)})`, `committing and sending them now (${sendCommand(f)})`);
}

function dirtyCode(f: CloseFacts): CloseBlocker | undefined {
  if (f.place === "main") return undefined;
  const { code } = splitUncommitted(f.uncommitted.ok ? f.uncommitted.value : [], f.specDir, f.also);
  if (code.length === 0) return undefined;
  return blocker("dirty-code", `uncommitted code on ${f.branch} (${previewPaths(code)})`, "committing it, or tell me what to do with it");
}

function originDown(origin: Origin): CloseBlocker | undefined {
  if (origin.kind === "offline") return blocker("offline", `origin is unreachable (${origin.reason})`, "the work is committed here; I'll push when it's back");
  if (origin.kind === "slow") return blocker("slow", `origin didn't answer in time (${origin.reason})`, "I'll check again before closing");
  return undefined;
}

function pendingBoard({ board, spec }: CloseFacts): CloseBlocker | undefined {
  if (!board.ok || !board.value) return undefined;
  const { n, state } = board.value;
  return blocker("pending-board", `${spec}'s board change #${n} ${state === "waits" ? "waits here" : "is not sent yet"}`, "spec.ts record status says why");
}

function unpushed(f: CloseFacts): CloseBlocker | undefined {
  if (!f.unpushed.ok || f.unpushed.value.commits === 0) return undefined;
  const { commits, code } = f.unpushed.value;
  if (f.place === "main" && code.length > 0) {
    return blocker("code-on-main", `${f.defaultBranch} has commits outside docs/specs I won't push (${previewPaths(code)})`, "say if they should go on a branch");
  }
  return blocker("unpushed", `${commits} ${commits === 1 ? "commit" : "commits"} on ${f.branch} aren't on the remote`, `sending them now (${sendCommand(f)})`);
}

function pendingDocs(f: CloseFacts): CloseBlocker | undefined {
  if (!f.pendingDocs?.ok || f.pendingDocs.value.length === 0) return undefined;
  return blocker("pending-docs", `spec docs on ${f.branch} aren't on ${f.defaultBranch} yet (${previewPaths(f.pendingDocs.value)})`, `publishing them now (${sendCommand(f)})`);
}

function notMergedBack(f: CloseFacts): CloseBlocker | undefined {
  if (!f.lane?.ok || f.lane.value.mergedBack) return undefined;
  return blocker("not-merged-back", `${f.branch} isn't merged back into ${f.lane.value.specBranch}`, `running ${sendCommand(f)} now`);
}

function prProblem({ pr, defaultBranch }: CloseFacts): CloseBlocker | undefined {
  if (pr?.kind !== "found") return undefined;
  const name = `PR #${pr.number} (${pr.branch})`;
  if (pr.state === "closed") return blocker("pr-closed", `${name} was closed without merging`, "say whether to reopen it or where the work goes");
  if (pr.base !== defaultBranch) return blocker("pr-base", `${name} targets ${pr.base}, not ${defaultBranch}`, "say if that's where it should land");
  if (pr.state !== "merged") return undefined;
  if (!pr.codeAfterMerge.ok) return unreadable(pr.codeAfterMerge, `what ${pr.branch} holds after ${name} merged`);
  return pr.codeAfterMerge.value ? blocker("code-after-merge", `${pr.branch} has code commits after ${name} merged`, "they need a new PR; say if I should open one") : undefined;
}

function noPr({ pr, spec }: CloseFacts): CloseBlocker | undefined {
  if (pr?.kind !== "none") return undefined;
  if (pr.group === undefined) return blocker("no-pr-group", `${pr.branch} has no PR and carries none of ${spec}'s PR groups`, "say where this work goes");
  if (pr.group.openPhases.length > 0 || pr.group.shipped) return undefined;
  return blocker("pr-not-opened", `every phase on ${pr.branch} is done and its PR isn't open`, "that's the PR question (execute §10)");
}

function sendCommand({ place, docs, spec }: CloseFacts): string {
  if (place === "lane") return `spec.ts merge-back ${spec} --push`;
  return docs === "main" && place === "branch" ? `spec.ts publish-docs ${spec}` : "spec.ts push";
}
