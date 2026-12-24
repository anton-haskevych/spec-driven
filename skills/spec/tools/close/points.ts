import { prClaimGroup } from "../claims/pr-claim";
import { previewPaths } from "../core/preview-paths";
import type { Result } from "../core/result";
import { WAY_OUT } from "../sessions/saved-edits-rules";
import type { Away, CloseFacts, RemoteFacts } from "./facts";
import type { OpenPoint, PointCode } from "./open-point";
import { splitUncommitted } from "./paths";

// Everything that is still open before a session can close.

type Rule = (facts: CloseFacts) => OpenPoint | OpenPoint[] | undefined;
type RemoteRule = (remote: RemoteFacts, facts: CloseFacts) => OpenPoint | OpenPoint[] | undefined;

// In the order they are told. A merged PR excuses nothing here: whoever reads the facts already counts its head as sent.
const HERE: readonly Rule[] = [
  ({ uncommitted }) => unreadable(uncommitted, "what's uncommitted"),
  dirtyDocs, dirtyCode,
  ({ unfinishedSave }) => unreadable(unfinishedSave, "whether sending the documents was finished"),
];

const REMOTE: readonly RemoteRule[] = [
  ({ worked }) => unreadable(worked, "which phases are this session's"),
  noNote,
  ({ doctor }, { spec }) => doctor.length ? point("doctor", `${spec}'s documents don't agree (${doctor[0]})`, `fix ${doctor.length === 1 ? "it" : `all ${doctor.length} errors that spec.ts doctor ${spec} lists`}`) : undefined,
  ({ statusDue }, { spec }) => statusDue && point("status", `${spec} should be ${statusDue} by now`, `spec.ts spec-status ${spec} ${statusDue}`),
  ({ board }) => unreadable(board, "the board or its pending changes"),
  pendingBoard,
  (_, facts) => facts.unfinishedSave.ok && facts.unfinishedSave.value ? point("unfinished-save", "sending the documents was not finished", sendCommand(facts)) : undefined,
  ({ unpushed }) => unreadable(unpushed, "which commits are on the remote"),
  notPushed,
  ({ pendingDocs }) => unreadable(pendingDocs, "which documents are on main"),
  notPublished,
  ({ lane }) => unreadable(lane, "the shared branch"),
  notMergedBack,
  prProblem, noPr,
];

export function openPoints(facts: CloseFacts): OpenPoint[] {
  const { remote } = facts;
  return [...HERE.flatMap((rule) => rule(facts) ?? []), ...remote.kind === "read" ? REMOTE.flatMap((rule) => rule(remote, facts) ?? []) : [away(remote)]];
}

const point = (code: PointCode, thing: string, next: string): OpenPoint => ({ code, thing, next });

const unreadable = (fact: Result<unknown> | undefined, what: string) =>
  fact && !fact.ok ? point("unreadable", `I can't read ${what} (${fact.reason})`, "look into it, the work may be here only") : undefined;

function away({ kind, reason }: Away): OpenPoint {
  if (kind === "unreadable") return point(kind, `I can't read the plan (${reason})`, "look into it, the work may be here only");
  return kind === "offline" ? point(kind, `origin can't be reached (${reason})`, "run this again when it is back")
    : point(kind, `origin didn't answer in time (${reason})`, "run this again in a moment");
}

function dirtyDocs({ uncommitted, specDir, also, spec }: CloseFacts) {
  const { mine } = splitUncommitted(uncommitted.ok ? uncommitted.value : [], specDir, also);
  return mine.length ? point("dirty-docs", `${spec}'s documents aren't committed (${previewPaths(mine)})`, "commit them") : undefined;
}

function dirtyCode({ uncommitted, specDir, also, place, branch }: CloseFacts) {
  if (place === "main") return undefined;
  const { code } = splitUncommitted(uncommitted.ok ? uncommitted.value : [], specDir, also);
  return code.length ? point("dirty-code", `there is uncommitted code on ${branch} (${previewPaths(code)})`, "commit it, or take back what isn't meant to stay") : undefined;
}

function noNote({ worked }: RemoteFacts, { spec }: CloseFacts) {
  const open = worked.ok ? worked.value.filter(({ isHeld, isPr, isDone, hasNote }) => isHeld && !isPr && !isDone && !hasNote) : [];
  return open.map(({ id }) => point("no-note", `phase ${id} has no hand-off note`, `spec.ts phase note ${spec} ${id} --file <note.md>`));
}

function pendingBoard({ board }: RemoteFacts, { spec }: CloseFacts) {
  if (!board.ok || board.value?.state !== "unsent") return undefined;
  const { n, reason } = board.value;
  return point("pending-board", `${spec}'s board change #${n} isn't sent yet${reason === undefined ? "" : ` (${reason})`}`, "it leaves by itself, run this again in a moment");
}

function notPushed({ unpushed }: RemoteFacts, facts: CloseFacts) {
  if (!unpushed.ok || unpushed.value.commits === 0) return undefined;
  const { commits, code, held } = unpushed.value;
  if (held !== undefined) return point("holds-key", held, WAY_OUT);
  if (facts.place === "main" && code.length > 0)
    return point("code-on-main", `${facts.defaultBranch} has commits outside the documents that I won't push (${previewPaths(code)})`, "say if they should go on a branch");
  return point("unpushed", `${commits} ${commits === 1 ? "commit" : "commits"} on ${facts.branch} ${commits === 1 ? "isn't" : "aren't"} on the remote`, sendCommand(facts));
}

function notPublished({ pendingDocs }: RemoteFacts, facts: CloseFacts) {
  if (!pendingDocs?.ok || pendingDocs.value.length === 0) return undefined;
  return point("pending-docs", `documents on ${facts.branch} aren't on ${facts.defaultBranch} yet (${previewPaths(pendingDocs.value)})`, sendCommand(facts));
}

function notMergedBack({ lane }: RemoteFacts, facts: CloseFacts) {
  if (!lane?.ok || lane.value.mergedBack) return undefined;
  const { specBranch, isMergedUp } = lane.value, thing = `${facts.branch} isn't merged back into ${specBranch}`;
  return isMergedUp ? point("not-merged-back", thing, sendCommand(facts))
    : point("not-merged-up", thing, `spec.ts merge-back ${facts.spec}, then the gates it names`);
}

function prProblem({ pr }: RemoteFacts, { defaultBranch }: CloseFacts) {
  if (pr?.kind === "failed") return point("unreadable", `I can't ask GitHub about the PR (${pr.reason})`, "run this again when it answers");
  if (pr?.kind !== "found") return undefined;
  const name = `PR #${pr.number} (${pr.branch})`;
  if (pr.state === "closed") return point("pr-closed", `${name} was closed without merging`, "say whether to reopen it or where the work goes");
  if (pr.base !== defaultBranch) return point("pr-base", `${name} targets ${pr.base}, not ${defaultBranch}`, "say if that's where it should land");
  if (pr.state !== "merged") return undefined;
  if (!pr.codeAfterMerge.ok) return unreadable(pr.codeAfterMerge, `what ${pr.branch} has after ${name} merged`);
  return pr.codeAfterMerge.value ? point("code-after-merge", `${pr.branch} has commits outside the documents after ${name} merged`, "say if they should get a new PR") : undefined;
}

function noPr({ pr }: RemoteFacts, { spec }: CloseFacts) {
  if (pr?.kind !== "none") return undefined;
  if (pr.group === undefined) return point("no-pr-group", `${pr.branch} has no PR and none of ${spec}'s PR groups`, "say where this work goes");
  if (pr.group.openPhases.length > 0 || pr.group.shipped) return undefined;
  return point("pr-not-opened", `every phase on ${pr.branch} is done and its PR isn't open`, "say if it should be opened now");
}

// How everything here gets to the remote.
export function sendArgs({ place, docs, spec }: CloseFacts): ["merge-back", string, "--push"] | ["publish-docs", string] | ["push"] {
  if (place === "lane") return ["merge-back", spec, "--push"];
  return docs === "main" ? ["publish-docs", spec] : ["push"];
}

const sendCommand = (facts: CloseFacts): string => `spec.ts ${sendArgs(facts).join(" ")}`;

// Giving the phase back came to nothing.
export function stillClaimed(held: Result<string[]>, { spec }: CloseFacts): OpenPoint {
  const what = held.ok ? held.value.map((id) => prClaimGroup(id) === undefined ? `phase ${id}` : `the PR of group ${prClaimGroup(id)}`).join(" and ") : `${spec} (${held.reason})`;
  return point("still-claimed", `this session still has ${what}`, `run spec.ts finish ${spec} again`);
}
