import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { readPrDoc } from "../plan/docs/pr-doc";
import type { PrLists } from "../pr/gh-lists";
import type { PrObservation } from "../pr/observe";
import { answersOf, type PullAnswer } from "../pr/pull-answers";
import { seenPulls, storePulls } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import { pullsDue } from "./rules";

export interface PullPorts {
  // The open PRs with their CI, and the newest of all states.
  lists(): Promise<Result<PrLists>>;
  // For those outside both lists.
  observe(numbers: readonly number[]): Promise<ReadonlyMap<number, PrObservation>>;
}

export interface PullsRead {
  at: number;
  answers: readonly PullAnswer[];
  problem?: string;
}

// GitHub's half of a round. Undefined: it was asked not long ago.
export async function readPulls(hub: Hub, project: string, { lists, observe }: PullPorts, at: number, every: number): Promise<Result<PullsRead | undefined>> {
  const last = read(hub, (db) => db.query<{ asked: number | null; problem: string | null }, [string]>("SELECT prs_tried_at AS asked, prs_problem AS problem FROM synced WHERE project = ?").get(project));
  if (!last.ok) return last;
  if (!pullsDue({ now: at, every, asked: last.value?.asked ?? undefined, problem: !!last.value?.problem })) return { ok: true, value: undefined };
  const listed = await lists();
  if (!listed.ok) return { ok: true, value: { at, answers: [], problem: listed.reason } };
  const { answers, unlisted } = answersOf(listed.value);
  const wanted = unsettledPulls(hub, project);
  if (!wanted.ok) return wanted;
  const known = new Set(answers.map(({ row }) => row.number));
  const others = await observe([...new Set([...unlisted, ...wanted.value])].filter((number) => !known.has(number)));
  const unknown = [...others].flatMap(([number, seen]) => (seen.kind === "unknown" ? [`GitHub didn't answer for PR #${number}: ${seen.reason}`] : []))[0];
  return { ok: true, value: { at, answers: [...answers, ...[...others.values()].flatMap((seen) => (seen.kind === "read" ? [seen.answer] : []))], ...(unknown && { problem: unknown }) } };
}

export function storePullsRead(hub: Hub, project: string, { at, answers, problem }: PullsRead, lease: Lease): Result<void> {
  if (answers.length > 0 || !problem) {
    const stored = storePulls(hub, project, answers, at, lease);
    if (!stored.ok) return stored;
  }
  return bookkeeping.markPullsAsked(hub, project, at, problem);
}

// Those last seen open, those a wait named, and the board's open ones.
function unsettledPulls(hub: Hub, project: string): Result<number[]> {
  const seen = seenPulls(hub, project);
  if (!seen.ok) return seen;
  const unsettled = [...seen.value].filter(([, row]) => row === "unread" || row.pull.state === "OPEN").map(([number]) => number);
  const view = confirmedRecord(hub, project, (path) => /^specs\/[^/]+\/prs\//.test(path));
  if (!view.ok) return view;
  const onBoard = view.value.paths().flatMap((path) => {
    const { doc } = readPrDoc(view.value.doc(path));
    return doc?.number !== undefined && !["merged", "closed", "not-opened"].includes(doc.state) && !seen.value.has(doc.number) ? [doc.number] : [];
  });
  return { ok: true, value: [...unsettled, ...onBoard] };
}
