import type { PhaseActivity } from "../board/activity";
import { rowKey } from "../core/row-key";
import type { Result } from "../core/result";
import type { SpecState } from "../core/spec-state";
import { type SpecLayout } from "../pr/groups";
import { isFinalPrGroup } from "../plan/docs/default-pr-group";
import { sessionLabel } from "../sessions/label";
import { cloudLaunch, isJudgedByClaudesList } from "../runtime/identity";
import type { Liveness } from "../runtime/liveness";
import type { LiveSession } from "../sessions/live";
import { inactiveClaimStatus } from "./inactive-status";
import { prClaimGroup } from "./pr-claim";
import { remoteHolderName, type Holder } from "./holder";
import type { Claim } from "./claim";
import type { LeftBehind } from "./release-rules";

// "remote": another machine's claim, read from origin. claimStatus never returns it: liveness can't be
// checked across machines.
export type ClaimStatus = "unknown" | "live" | "done" | "gone" | "closed" | "remote";

export interface HeldClaim {
  claim: Claim;
  status: ClaimStatus;
  holder?: Holder;
  // Of a closed one: what its session left in its folder.
  left?: LeftBehind;
}

export interface ClaimContext {
  sessions: Result<LiveSession[]>;
  // A Codex command can't see every session, so one missing from its list may still run.
  unlistedMayRun: boolean;
  // Every listed worktree, not only the board's live ones: a merged worktree still holds its claim.
  worktrees: ReadonlySet<string>;
  baseStates: ReadonlyMap<string, SpecState>;
  // By session id, for sessions this list cannot judge. Callers gather it (crew/claim-evidence.ts).
  evidence?: ReadonlyMap<string, Liveness>;
}

export interface TakeView {
  baseState?: SpecState;
  ownState?: SpecState;
  activity: ReadonlyMap<string, PhaseActivity>;
  currentPath: string;
  currentBranch?: string;
  layout?: SpecLayout;
}

// Unknown comes first: if session files can't be read, no claim may look abandoned.
export function claimStatus(claim: Claim, context: ClaimContext): ClaimStatus {
  const known = context.evidence?.get(claim.sessionId)?.kind;
  if (known === "running") return "live";
  if (known === "ended") return inactiveClaimStatus(claim, context);
  if (!context.sessions.ok) return "unknown";
  if (context.sessions.value.some((session) => session.sessionId === claim.sessionId)) return "live";
  if (known === "unknown" || context.unlistedMayRun || !isJudgedByClaudesList(claim.sessionId)) return "unknown";
  return inactiveClaimStatus(claim, context);
}

// Why nobody can say whether the holder still works.
export function unknownReason({ sessionId }: Claim, { evidence, sessions }: ClaimContext): string {
  const known = evidence?.get(sessionId);
  if (known?.kind === "unknown") return known.reason;
  if (!sessions.ok) return sessions.reason;
  return cloudLaunch(sessionId) === undefined ? "its session runs in another app" : "its session runs in the cloud";
}

export function isStale(status: ClaimStatus): boolean {
  return status === "done" || status === "gone" || status === "closed";
}

export function takeRefusal(spec: string, phase: string, view: TakeView): string | undefined {
  const states = [view.baseState, view.ownState].filter((state) => state !== undefined);
  if (states.length === 0) return `no spec named ${spec}`;
  const group = prClaimGroup(phase);
  if (group !== undefined) return isFinalPrGroup(view.layout, group) || states.some((state) => state.phases.some((candidate) => candidate.edges.pr === group)) ? undefined : `PR group ${group} is not in ${spec}`;
  if (!states.some((state) => state.phases.some((candidate) => candidate.id === phase))) return `phase ${phase} is not in ${spec}`;
  // A setup or check phase begun in the spec's folder goes on in its own.
  if (view.currentBranch !== undefined && view.layout?.ownPlaces.get(phase)?.branch === view.currentBranch) return undefined;
  const activity = view.activity.get(rowKey({ spec, phase }));
  const elsewhere = [...(activity?.wipIn ?? []), ...(activity?.tickedIn ?? [])].find((path) => path !== view.currentPath);
  return elsewhere ? `phase ${phase} is in progress in ${elsewhere}` : undefined;
}

export function heldName(held: HeldClaim): string {
  return held.holder ? remoteHolderName({ claim: held.claim, holder: held.holder }) : holderName(held.claim);
}

export function holderName(claim: Claim): string {
  return sessionLabel(claim.sessionName, claim.sessionId);
}
