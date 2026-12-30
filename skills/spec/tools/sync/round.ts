import { storeClaims } from "../claims/claim-store";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import { newestEvent } from "../hub/events";
import type { Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { stepTo, storedTip, storeStep, TIP_MOVED, type RecordHistory } from "../record/confirmed";
import { unsentChanges } from "../record/unsent";
import { storeCloudTips } from "./cloud-tips";
import type { Known, RemoteState } from "./fetch";
import { storeRemoteRefs } from "./remote-refs";
import { readPulls, storePullsRead, type PullPorts } from "./pulls";
import { storedTips, storeTips } from "./tips";

export interface RoundPorts {
  remote(known: Known): Promise<Result<RemoteState>>;
  history: RecordHistory;
  pulls: PullPorts;
  now(): number;
}

// What the hub knew before the remote was read. Whatever changed here since then is newer than what was read.
export interface Begun {
  project: string;
  lease: Lease;
  at: number;
  tip: string | undefined;
  event: number;
  known: Known;
}

// Git's half and GitHub's, side by side: each takes about a second. Answers with what went wrong in Git's. GitHub's problem
// is kept with the PRs, because the board is current without them.
export async function runRound(hub: Hub, project: string, lease: Lease, ports: RoundPorts, pullsEvery: number): Promise<string | undefined> {
  const begun = beginRound(hub, project, lease, ports.now());
  if (!begun.ok) return begun.reason;
  const [state, pulls] = await Promise.all([ports.remote(begun.value.known), readPulls(hub, project, ports.pulls, begun.value.at, pullsEvery)]);
  const problem = state.ok ? storeRound(hub, begun.value, state.value, ports.history) : state.reason;
  const stored = pulls.ok && pulls.value ? storePullsRead(hub, project, pulls.value, lease) : pulls;
  return problem ?? (stored.ok ? undefined : stored.reason);
}

export function beginRound(hub: Hub, project: string, lease: Lease, at: number): Result<Begun> {
  const event = newestEvent(hub);
  if (!event.ok) return event;
  const tip = storedTip(hub, project);
  if (!tip.ok) return tip;
  const tips = storedTips(hub, project);
  if (!tips.ok) return tips;
  const claims = read(hub, (db) => new Set(db.query<{ sha: string }, [string]>("SELECT remote_sha AS sha FROM claims WHERE project = ? AND body IS NOT NULL").all(project).map(({ sha }) => sha)));
  return claims.ok ? { ok: true, value: { project, lease, at, tip: tip.value, event: event.value, known: { record: tip.value, claims: claims.value, tips: tips.value } } } : claims;
}

export function storeRound(hub: Hub, begun: Begun, state: RemoteState, history: RecordHistory): string | undefined {
  const { project, lease, at, event } = begun;
  const record = state.transferProblem && !state.record ? { ok: false as const, reason: state.transferProblem } : storeRecord(hub, begun, state.record, history);
  const claims = state.claims.ok ? storeClaims(hub, project, state.claims.value, event, lease) : state.claims;
  const tips = storeTips(hub, project, state, at, lease);
  const cloud = storeCloudTips(hub, project, state.cloud ?? [], at, lease);
  const left = state.left ? storeRemoteRefs(hub, project, state.left, at, lease) : { ok: true as const };
  // A part that was skipped keeps its old time, so nobody takes it for current.
  const marked = bookkeeping.markRead(hub, project, { ...(record.ok && record.value && { record: at }), ...(claims.ok && { claims: at }), ...(tips.ok && !state.transferProblem && { main: at }) }, lease);
  return [record, claims, tips, cloud, left, marked].flatMap((part) => (part.ok ? [] : [part.reason]))[0] ?? state.transferProblem;
}

// True when the hub now has at least what was read.
function storeRecord(hub: Hub, { project, lease, tip }: Begun, fetched: string | undefined, history: RecordHistory): Result<boolean> {
  if (!fetched) return { ok: true, value: tip === undefined };
  const waiting = unsentChanges(hub, project);
  if (!waiting.ok) return waiting;
  const move = stepTo(history, project, tip, fetched, true, new Set(waiting.value.map(({ marker }) => marker)));
  if (!move.ok) return move;
  if (move.value === "same" || move.value === "older") return { ok: true, value: move.value === "same" };
  const stored = storeStep(hub, project, move.value, lease);
  if (stored.ok) return { ok: true, value: true };
  // A command stored its own change in the meantime. The next round goes on from there.
  return stored.reason === TIP_MOVED ? { ok: true, value: false } : stored;
}
