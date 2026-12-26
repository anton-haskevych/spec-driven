import { olderThanDays } from "../core/age";
import { isOverdue, isoDay } from "../core/schedule";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { describeLeft } from "../claims/release-rules";
import { heldName, type HeldClaim } from "../claims/rules";
import { legacyClaudeRef } from "../sessions/own";
import { sessionKey } from "../runtime/identity";
import { ownerOf } from "../workspaces/owner";
import { sessionLabel } from "../sessions/label";
import type { BoardView } from "./observed";
import { runtimeHolderName } from "./runtime-flight";
import type { RuntimeBoardClaim } from "./runtime-claim-inputs";
import type { AttentionRow, FlightNext, FlightRow } from "./model";
import { deployWaits } from "./deploy-waits";
import { cardRows } from "./card-rows";
import { closedFinalPrs, unopenedPrs } from "./record-rows";
import { unsavedWork } from "./unsaved-work";
import { mainAheadRows } from "./main-ahead";
import type { ParkedPhase } from "./parked";
import { rowKey, splitKey } from "../core/row-key";

export const REMOTE_CLAIM_STALE_DAYS = 3;
export const IDLE_CLAIM_DAYS = 2;

export function needsYou(active: readonly SpecNode[], inputs: BoardView, now: Date, inFlight: readonly FlightRow[], parked: Iterable<ParkedPhase> = []): AttentionRow[] {
  const today = isoDay(now);
  const states = active.flatMap((node) => inputs.states.get(node.spec.name) ?? []);
  return [...mainAheadRows(inputs, now), ...(inputs.mainBehind ? [{ kind: "main-behind" as const, ...inputs.mainBehind }] : []), ...questions(parked), ...cardRows(inputs), ...unopenedPrs(inFlight), ...closedFinalPrs([...inputs.nodes.values()], inputs.prDocs), ...prAttention(inFlight), ...closedClaims(inputs, inFlight), ...oldRemoteClaims(inputs, inFlight, now), ...idleClaims(inputs, inFlight, now), ...active.flatMap((node) => overdue(node, inputs.states.get(node.spec.name), today)), ...awaitingDeploy(states, inputs.nodes), ...unsavedWork(inputs, now), ...mergedTrees(inputs)];
}

function questions(parked: Iterable<ParkedPhase>): AttentionRow[] {
  return [...parked].map(({ spec, phase, park }) => ({
    kind: "question",
    spec,
    phase,
    question: park.question,
    ...(park.recommend ? { recommend: park.recommend } : {}),
    since: park.parkedAt,
  }));
}

export function prAttention(inFlight: readonly FlightRow[]): AttentionRow[] {
  const byPr = new Map<number, AttentionRow>();
  for (const row of inFlight) {
    const attention = prVerdictRow(row);
    if (attention && "pr" in attention && !byPr.has(attention.pr)) byPr.set(attention.pr, attention);
  }
  return [...byPr.values()];
}

const PR_KINDS: Partial<Record<FlightNext, "merge" | "pr-review" | "pr-approved" | "pr-changes">> = {
  merge: "merge",
  "awaiting review": "pr-review",
  approved: "pr-approved",
  "changes requested": "pr-changes",
};

function prVerdictRow(row: FlightRow): AttentionRow | undefined {
  if (!row.pr || row.pr === "unknown") return undefined;
  const where = { spec: row.spec, ...(row.phase ? { phase: row.phase } : {}), ...(row.prGroup ? { prGroup: row.prGroup } : {}) };
  if (row.next === "fix CI") return { kind: "fix", ...where, pr: row.pr.number, failing: row.pr.failing ?? 0 };
  const kind = PR_KINDS[row.next];
  return kind ? { kind, ...where, pr: row.pr.number } : undefined;
}

function holder(held: HeldClaim | RuntimeBoardClaim): string {
  return "document" in held ? runtimeHolderName(held) : heldName(held);
}

function closedClaims(inputs: BoardView, inFlight: readonly FlightRow[]): AttentionRow[] {
  const shown = new Set(inFlight.map(rowKey));
  return inputs.claims
    .filter((held) => held.status === "closed" && shown.has(rowKey(held.claim)))
    .map((held) => {
      const left = held.left && describeLeft(held.left);
      return { kind: "claim", spec: held.claim.spec, phase: held.claim.phase, holder: holder(held), ...(left && { left }) };
    });
}

// No liveness across machines, so age is the only signal that a remote holder went silent.
function oldRemoteClaims(inputs: BoardView, inFlight: readonly FlightRow[], now: Date): AttentionRow[] {
  const shown = new Set(inFlight.map(rowKey));
  return inputs.claims
    .filter((held) => held.status === "remote" && shown.has(rowKey(held.claim)) && olderThanDays(new Date(held.claim.claimedAt), now, REMOTE_CLAIM_STALE_DAYS))
    .map((held) => ({ kind: "remote-claim", spec: held.claim.spec, phase: held.claim.phase, holder: holder(held), since: held.claim.claimedAt }));
}

// Idle, never stale: `isStale` means safe to take over, and a live session's claim is not that. A
// `shell` session's turn is over; a `startedAt` time says nothing about when it went quiet.
function idleClaims(inputs: BoardView, inFlight: readonly FlightRow[], now: Date): AttentionRow[] {
  const observed = "snapshot" in inputs ? inputs.snapshot.sessions
    : inputs.sessions !== "local" && inputs.sessions.ok ? inputs.sessions.value : [];
  const idle = new Map<string, { session: string; since: string }>();
  for (const session of observed) {
    const qualified = "ref" in session;
    if (session.status === "busy" || (qualified ? session.changedFrom : session.updatedFrom) !== "updatedAt") continue;
    if (qualified && ownerOf(session.cwd, inputs.worktreePaths) === undefined) continue;
    const since = qualified ? new Date(session.changedAt) : session.updatedAt;
    if (!olderThanDays(since, now, IDLE_CLAIM_DAYS)) continue;
    const key = sessionKey(qualified ? session.ref : legacyClaudeRef(session.sessionId));
    const label = sessionLabel(session.name, qualified ? session.ref.id : session.sessionId);
    idle.set(key, { session: label, since: since.toISOString() });
  }
  const shown = new Set(inFlight.map(rowKey));
  const rows = new Map<string, Extract<AttentionRow, { kind: "idle-claim" }>>();
  for (const { claim, status } of inputs.claims) {
    if (status !== "live" || !shown.has(rowKey(claim))) continue;
    const id = sessionKey("ref" in claim ? claim.ref : legacyClaudeRef(claim.sessionId));
    const session = idle.get(id);
    if (!session) continue;
    const key = `${id}\0${claim.spec}`;
    const row = rows.get(key) ?? { kind: "idle-claim", spec: claim.spec, phases: [], ...session };
    rows.set(key, { ...row, phases: [...row.phases, claim.phase] });
  }
  return [...rows.values()];
}

function mergedTrees(inputs: BoardView): AttentionRow[] {
  return inputs.counts.merged > 0 ? [{ kind: "prune", trees: inputs.counts.merged }] : [];
}

function overdue(node: SpecNode, state: SpecState | undefined, today: string): AttentionRow[] {
  const spec = node.spec.name;
  const specRow: AttentionRow[] = node.meta.due && isOverdue(node.meta.due, today) ? [{ kind: "overdue", spec, due: node.meta.due }] : [];
  const phaseRows = (state?.phases ?? []).flatMap((phase): AttentionRow[] => {
    const due = phase.schedule.due;
    return !phase.done && due && isOverdue(due, today) ? [{ kind: "overdue", spec, phase: phase.id, due }] : [];
  });
  return [...specRow, ...phaseRows];
}

function awaitingDeploy(states: readonly SpecState[], nodes: ReadonlyMap<string, SpecNode>): AttentionRow[] {
  const waits = Map.groupBy(deployWaits(states, nodes), wait => wait.target);
  return [...waits].map(([key, rows]) => {
    const { spec, phase = "" } = splitKey(key);
    const waiting = rows.map(row => row.waiter);
    const details = rows.map(row => row.waiter + (row.detail ?? ""));
    return { kind: "deploy", spec, phase, waiting, ...(rows.some(row => row.detail) && { details }) };
  });
}
