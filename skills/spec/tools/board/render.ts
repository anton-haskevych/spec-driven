import { readyLabel } from "../plan/work-left";
import { pileLine } from "../cards/ranking";
import { counted } from "../core/counted";
import { alignColumns } from "../core/columns";
import { INVALID_OWNER } from "../core/people";
import { ago, agoInSeconds, clock, EMPTY, lane, monthDay, prCell, rowName, sessionCell, stamp, workspaceCell, workspaceName } from "./cells";
import type { AttentionRow, Board, CloudCell, FlightRow, ReadyRow } from "./model";
import { mainBehindText } from "./main-behind";
import { focusSection } from "./render-focus";
import { personSection } from "./render-person";

export type Lane = "focus" | "flight" | "ready" | "noCode" | "blocked" | "you";
export const LANES: readonly Lane[] = ["focus", "flight", "ready", "noCode", "blocked", "you"];

export const READY_CAP = 8;
export const BLOCKED_CAP = 5;

const SHORT_SHA = 7;
const NEXT_COMMAND: Record<ReadyRow["next"], string> = { prep: "/spec prep", create: "/spec create", review: "/spec review", execute: "/spec execute" };
const STALE_BASE: Record<Exclude<Board["base"]["mode"], "fetched">, string> = {
  offline: "offline",
  busy: "fetch skipped (busy)",
  local: "local",
};

// `who`: the board's FOCUS rows were filtered to this person; the lane shows even when none are left.
export function renderBoard(board: Board, options: { lane?: Lane; who?: string; readOnly?: boolean } = {}): string {
  const now = new Date(board.generatedAt);
  const sections: Record<Lane, string> = {
    focus: focusSection(board, now, options.who),
    flight: lane("IN FLIGHT", alignColumns(flightCells(board, now))),
    ready: lane("READY   ★ = shares no files with anything in flight", capped(readyCells(board, options.readOnly), READY_CAP, "ready", options.lane)),
    noCode: lane("SETUP, CHECKS AND QUESTIONS", alignColumns(board.lanes.noCode.map(row =>
      [readyLabel(row.work), rowName(row), row.title, row.blocks?.map(text => "blocks " + text).join(", ") ?? "", readyNote(row, board)]))),
    blocked: lane("BLOCKED", capped(blockedCells(board), BLOCKED_CAP, "blocked", options.lane)),
    you: lane("NEEDS YOU", alignColumns(board.lanes.needsYou.map((row) => attentionCells(row, now, options.readOnly)))),
  };
  const shown = LANES.filter(name => name !== "noCode" || board.lanes.noCode.length).filter((name) => name !== "focus" || board.lanes.focus.length > 0 || board.footer.otherSessions?.length || options.who !== undefined);
  const body = options.lane ? [sections[options.lane]] : [...shown.map((name) => sections[name]), ...cardSection(board), footer(board)].filter(Boolean);
  const unknown = board.who?.unknown ? ["Can't tell who you are (no git user.name): showing everyone's work, owners marked."] : [];
  const people = options.lane ? [] : (board.people ?? []).map((work) => personSection(work, now));
  const warnings = [...(board.footer.observation ?? []), ...(options.lane ? sourceWarnings(board) : [])];
  return [header(board, now), ...warnings, ...unknown, ...people, ...body].join("\n\n");
}

function header(board: Board, now: Date): string {
  const { branch, date, mode, readAt } = board.base;
  const sha = board.base.sha.slice(0, SHORT_SHA);
  const read = readAt && `read ${agoInSeconds(new Date(readAt), now)} ago`;
  const freshness =
    mode === "fetched" ? `origin/${branch} ${sha}${read ? "" : ` · fetched ${clock(now)}`}` : `${STALE_BASE[mode]}, origin/${branch} as of ${sha} ${stamp(new Date(date))}${read ? ` · ${read}` : ""}`;
  const { focus, inFlight, ready, noCode, blocked, needsYou } = board.lanes;
  const inCloud = inFlight.filter(({ cloud }) => cloud).length;
  const counts = `${focus.length > 0 ? `${focus.length} focus · ` : ""}${inFlight.length - inCloud} in flight · ${inCloud ? `${inCloud} in the cloud · ` : ""}${ready.length} ready · ${noCode.length ? noCode.length + " no code · " : ""}${blocked.length} blocked · ${needsYou.length} ${needsYou.length === 1 ? "needs" : "need"} you`;
  return `spec board · ${board.repo} · ${freshness}\n${counts}`;
}

function capped(rows: ReadonlyArray<readonly string[]>, cap: number, name: Lane, asked: Lane | undefined): string[] {
  if (asked === name || rows.length <= cap) return alignColumns(rows);
  return [...alignColumns(rows.slice(0, cap)), `+${rows.length - cap} more → /spec list ${name}`];
}

function flightCells(board: Board, now: Date): string[][] {
  return board.lanes.inFlight.map((row) => row.cloud ? cloudCells(row, row.cloud, now) : [rowName(row), flightHolder(row, board), sessionCell(row.session, now), prCell(row.pr), flightNext(row, board)]);
}

function flightHolder(row: FlightRow, board: Board): string {
  const workspace = workspaceCell(row.workspace, board);
  if (!row.app) return row.workspace ? workspace : row.holder ?? workspace;
  const holder = row.person ? [row.person, row.host].filter(Boolean).join("@") : row.holder;
  return [row.workspace && workspace, holder, row.app, !row.person && row.host].filter(Boolean).join(" · ");
}

function cloudCells(row: FlightRow, { done, of, lastPush }: CloudCell, now: Date): string[] {
  const next = row.next === "executing" && of !== undefined ? `${done} of ${of} tasks done` : row.next;
  return [`☁ ${rowName(row)}`, row.app ?? "Cloud · provider unknown", lastPush ? `pushed ${ago(new Date(lastPush), now)} ago` : EMPTY, prCell(row.pr), next];
}

function flightNext(row: FlightRow, board: Board): string {
  if (!row.workspace || !row.alsoIn) return row.next;
  const names = [row.workspace, ...row.alsoIn].map((workspace) => workspaceName(workspace, board));
  return `ticked in ${names.length} worktrees: ${names.join(", ")}`;
}

function readyCells(board: Board, readOnly = false): string[][] {
  return board.lanes.ready.map((row, index) => [
    `${index + 1} ${row.safe ? "★" : " "}`,
    [rowName(row), row.work && readyLabel(row.work)].filter(Boolean).join("  "),
    readOnly ? row.next : NEXT_COMMAND[row.next],
    row.priority ?? "",
    row.overdue ? "⚠ overdue" : row.due ? monthDay(row.due) : "",
    readyNote(row, board),
  ]);
}

function readyNote(row: ReadyRow, board: Board): string {
  const parts = [ownerMark(row.owner), row.focusBand, row.stale ? `⚠ stale: ${row.stale}` : undefined, placementNote(row, board)];
  const shared = row.overlaps?.map(o => o.other + " (" + o.shared.join(", ") + ")") ?? row.sharesWith;
  if (shared?.length) parts.push("shares files with " + shared.join(", "));
  if (row.sharesWithPhase) parts.push("shares files with phase " + row.sharesWithPhase);
  if (!shared?.length && !row.sharesWithPhase && board.footer.sessions) parts.push("no known file overlap");
  return parts.filter(Boolean).join(" · ");
}

function ownerMark(owner: string | undefined): string | undefined {
  if (owner === undefined) return undefined;
  return owner === INVALID_OWNER ? "(owner?)" : `(${owner})`;
}

function placementNote(row: ReadyRow, board: Board): string {
  if (row.treeBusy) return row.treeBusy;
  if (row.readyIn) return `in ${workspaceName(row.readyIn.workspace, board)} (needs ${row.readyIn.needs.join(", ")}, ticked there)`;
  if (row.onlyOn) return `only on ${row.onlyOn}`;
  return row.unblocks > 0 ? `unblocks ${row.unblocks}` : "";
}

function blockedCells(board: Board): string[][] {
  return board.lanes.blocked.map((row) => [rowName(row), row.reasons.join("; ")]);
}

export function attentionCells(row: AttentionRow, now: Date, readOnly = false): string[] {
  const advice = (step: string) => readOnly ? "" : ` → ${step}`;
  switch (row.kind) {
    case "question":
      return [`${rowName(row)} asks: ${row.question}`, row.recommend ? `I'd say ${row.recommend}` : "answer it"];
    case "merge":
      return [`#${row.pr} checks pass${advice("merge")}`, rowName(row)];
    case "open-pr":
      return [`built, PR not opened${advice("open it")}`, `${row.spec}${row.prGroup ? ` PR ${row.prGroup}` : ""} · phases ${row.phases.join(", ")}`];
    case "final-pr-closed":
      return [`#${row.pr} final PR closed${advice(`reopen it, or carry on without it: tell the overseer which`)}`, row.spec];
    case "fix":
      return [`#${row.pr} ${row.failing} ${row.failing === 1 ? "check" : "checks"} failing${advice("fix")}`, rowName(row)];
    case "pr-review":
      return [`#${row.pr} awaiting review → open the PR`, rowName(row)];
    case "pr-approved":
      return [`#${row.pr} approved${advice("merge")}`, rowName(row)];
    case "pr-changes":
      return [`#${row.pr} changes requested${advice("relaunch")}`, rowName(row)];
    case "overdue":
      return [`⚠ overdue (due ${monthDay(row.due)})`, rowName(row)];
    case "claim":
      return [row.left ? `stopped, with ${row.left}` : "claim by a closed session", `${rowName(row)}${readOnly ? ` · ${row.holder}` : advice(row.left ? "continue it" : "resume or release")}`];
    case "main-ahead":
      if (readOnly) return [`${row.branch} has ${counted(row.commits, "commit")} not on origin`, `since ${ago(new Date(row.since), now)} ago${row.conflict ? " · conflicts with origin" : ""}`];
      return [`${row.branch} has ${counted(row.commits, "commit")} not on origin`, `since ${ago(new Date(row.since), now)} ago → ${row.conflict ? "origin changed the same lines: spec.ts resolve-docs" : "push them: spec.ts push"}, in the ${row.branch} checkout`];
    case "main-behind":
      return [mainBehindText(row)];
    case "prune":
      if (readOnly) return [`${row.trees} merged ${row.trees === 1 ? "tree" : "trees"}`];
      return [`prune ${row.trees} merged ${row.trees === 1 ? "tree" : "trees"}`, "finished ones go by themselves, trees prune says why one stays"];
    case "unsaved-work":
      return [`${counted(row.ahead, "commit")} and ${counted(row.edited, "edited file")} not on origin`, `${row.tree} · ${row.who} on ${row.host}, last wrote ${ago(new Date(row.since), now)} ago${advice(row.here ? "push it" : "ask them to push it")}`];
    case "idle-claim":
      return [`claim idle ${ago(new Date(row.since), now)}`, `${row.spec} · ${row.phases.join(", ")}${readOnly ? ` · ${row.session}` : advice(`switch to ${row.session} or take it over`)}`];
    case "remote-claim":
      return [`remote claim ${ago(new Date(row.since), now)} old`, `${rowName(row)}${readOnly ? ` · ${row.holder}` : advice(`ask ${row.holder} or take it over`)}`];
    case "deploy":
      return [`not deployed${advice("deploy")}`, rowName(row), `needed by ${(row.details ?? row.waiting).join(", ")}`];
    case "spec-complete":
      return [row.spec, row.hasFollowUps ? "All required phases finished. Is the spec complete?" : "All phases finished. Is the spec complete?"];
    case "card-close":
      return [`Card ${row.card} can close: ${row.covers.join(", ")} complete`, row.title + advice("verify the request and close with evidence")];
    case "card-open":
      return [`Card ${row.card} is done, but ${row.open.join(", ")}`, `${row.title} → check it`];
    default:
      return unrendered(row);
  }
}

function unrendered(row: never): never {
  throw new Error(`no needs-you line for ${JSON.stringify(row)}`);
}

function cardSection({ cards }: Board): string[] {
  if (!cards) return [];
  const lines = cards.open.map(item => [item.slug, item.priority, item.due, item.title].filter(Boolean).join(" · "));
  if (cards.unranked.length) lines.push(pileLine(cards.unranked.length));
  return [lane("CARDS", [...lines, ...cards.warnings])];
}

function footer(board: Board): string {
  const { unknownBase, unreadable, paused, duplicates } = board.footer;
  const counts = [
    [unknownBase, "unknown base"],
    [unreadable, "unreadable"],
    [paused, "paused"],
  ] as const;
  const summary = counts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`);
  return [
    ...(summary.length ? [summary.join(" · ")] : []),
    ...(duplicates.length > 0 ? [`duplicate spec names: ${duplicates.join(", ")}`] : []),
    ...sourceWarnings(board),
  ].join("\n");
}

function sourceWarnings({ generatedAt, footer: { prs, prsNote, sessions, foldersCheckedAt } }: Board): string[] {
  return [
    ...(prs ? [`PRs unavailable: ${prs}`] : []),
    ...(prsNote ? [`PRs ${prsNote}`] : []),
    ...(sessions ? [`sessions unavailable: ${sessions}`] : []),
    ...(foldersCheckedAt ? [`new edits in other folders checked up to ${ago(new Date(foldersCheckedAt), new Date(generatedAt))} ago`] : []),
  ];
}
