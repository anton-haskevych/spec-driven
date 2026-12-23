import { storeClaims } from "../claims/claim-store";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import { newestEvent } from "../hub/events";
import type { Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { readPrDoc } from "../plan/docs/pr-doc";
import type { PrObservation } from "../pr/observe";
import { seenPulls, storePulls } from "../pr/seen-pulls";
import { confirmedRecord, stepTo, storedTip, storeStep, TIP_MOVED, type RecordHistory } from "../record/confirmed";
import type { RemoteState } from "./fetch";
import { PULLS_EVERY_MS } from "./rules";
import { storeTips } from "./tips";

export interface RoundPorts {
  // `known`: claims the hub has already, by commit.
  remote(known: ReadonlySet<string>): Promise<Result<RemoteState>>;
  history: RecordHistory;
  pulls(numbers: readonly number[]): Promise<ReadonlyMap<number, PrObservation>>;
  now(): number;
}

// What the hub knew before the remote was read. Whatever changed here since then is newer than what was read.
export interface Begun {
  project: string;
  lease: Lease;
  at: number;
  tip: string | undefined;
  event: number;
  claims: ReadonlySet<string>;
}

// Answers with what went wrong. The parts that worked are stored.
export async function runRound(hub: Hub, project: string, lease: Lease, ports: RoundPorts): Promise<string | undefined> {
  const begun = beginRound(hub, project, lease, ports.now());
  if (!begun.ok) return begun.reason;
  const state = await ports.remote(begun.value.claims);
  if (!state.ok) return state.reason;
  return storeRound(hub, begun.value, state.value, ports.history) ?? await readPulls(hub, project, lease, ports);
}

export function beginRound(hub: Hub, project: string, lease: Lease, at: number): Result<Begun> {
  const event = newestEvent(hub);
  if (!event.ok) return event;
  const tip = storedTip(hub, project);
  if (!tip.ok) return tip;
  const claims = read(hub, (db) => new Set(db.query<{ sha: string }, [string]>("SELECT remote_sha AS sha FROM claims WHERE project = ?").all(project).map(({ sha }) => sha)));
  return claims.ok ? { ok: true, value: { project, lease, at, tip: tip.value, event: event.value, claims: claims.value } } : claims;
}

export function storeRound(hub: Hub, begun: Begun, state: RemoteState, history: RecordHistory): string | undefined {
  const { project, lease, at, event } = begun;
  const record = storeRecord(hub, begun, state.record, history);
  const claims = state.claims.ok ? storeClaims(hub, project, state.claims.value, event, lease) : state.claims;
  const tips = storeTips(hub, project, state.main, state.branches, lease);
  // A part that was skipped keeps its old time, so nobody takes it for current.
  const marked = bookkeeping.markRead(hub, project, { ...(record.ok && record.value && { record: at }), ...(claims.ok && { claims: at }) }, { lease });
  return [record, claims, tips, marked].flatMap((part) => (part.ok ? [] : [part.reason]))[0];
}

// True when the hub now has at least what was read.
function storeRecord(hub: Hub, { project, lease, tip }: Begun, fetched: string | undefined, history: RecordHistory): Result<boolean> {
  if (!fetched) return { ok: true, value: tip === undefined };
  const move = stepTo(history, project, tip, fetched, true);
  if (!move.ok) return move;
  if (move.value === "same" || move.value === "older") return { ok: true, value: move.value === "same" };
  const stored = storeStep(hub, project, move.value, lease);
  if (stored.ok) return { ok: true, value: true };
  // A command stored its own change in the meantime. The next round goes on from there.
  return stored.reason === TIP_MOVED ? { ok: true, value: false } : stored;
}

async function readPulls(hub: Hub, project: string, lease: Lease, { pulls, now }: RoundPorts): Promise<string | undefined> {
  const at = now();
  const asked = read(hub, (db) => db.query<{ at: number | null }, [string]>("SELECT prs_at AS at FROM synced WHERE project = ?").get(project)?.at ?? 0);
  if (!asked.ok) return asked.reason;
  const numbers = openPulls(hub, project);
  if (!numbers.ok) return numbers.reason;
  if (numbers.value.length === 0 || (at >= asked.value && at - asked.value < PULLS_EVERY_MS)) return undefined;
  const answers = await pulls(numbers.value);
  const readings = [...answers.values()].flatMap((answer) => (answer.kind === "read" ? [answer.pr] : []));
  const stored = storePulls(hub, project, readings, lease);
  if (!stored.ok) return stored.reason;
  bookkeeping.markRead(hub, project, { prs: at }, { lease, pulls: readings.map(({ number }) => number) });
  return [...answers].flatMap(([number, answer]) => (answer.kind === "unknown" ? [`GitHub didn't answer for PR #${number}: ${answer.reason}`] : []))[0];
}

// The record's open PRs, and those a wait named that aren't settled.
function openPulls(hub: Hub, project: string): Result<number[]> {
  const seen = seenPulls(hub, project);
  if (!seen.ok) return seen;
  const waited = [...seen.value].filter(([, row]) => row === "unread" || row.pull.state === "OPEN").map(([number]) => number);
  const view = confirmedRecord(hub, project, (path) => /^specs\/[^/]+\/prs\//.test(path));
  if (!view.ok) return view;
  const onBoard = view.value.paths().flatMap((path) => {
    const { doc } = readPrDoc(view.value.doc(path));
    return doc?.number !== undefined && !["merged", "closed", "not-opened"].includes(doc.state) ? [doc.number] : [];
  });
  return { ok: true, value: [...new Set([...waited, ...onBoard])] };
}
