import type { PhaseActivity } from "../board/activity";
import type { BoardRunners } from "../board/load";
import { prClaimGroup } from "../claims/pr-claim";
import type { ClaimContext, HeldClaim } from "../claims/rules";
import type { Claim } from "../claims/claim";
import type { Result } from "../core/result";
import { prTreeName } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { baseBranchOf, type SpecLayout } from "../pr/groups";
import { isFinalPrGroup } from "../plan/docs/default-pr-group";
import { INVALID_OWNER, isOffered } from "../core/people";
import type { SpecState } from "../core/spec-state";
import type { Env } from "../core/env";
import type { LiveSession } from "../sessions/live";
import type { Workspace } from "../workspaces/list";
import type { Pin } from "../publish/snapshot";
import type { AddedTree } from "./acquire";
import type { Freshness, OpenFolder } from "./freshness";
import { describeHolder, findTree, treeHolder, treeOnBranch, type GroupPhases, type TreeHolder } from "./find";
import type { TreeName } from "./naming";
import type { SetupReport } from "./setup";

export const PLACE_FETCH_TIMEOUT_MS = 10_000;

export interface PlaceDeps extends BoardRunners {
  env: Env;
  home: string;
  // Whether the sessions behind these claims still work, where the session list cannot tell.
  evidence?(commonDir: string, claims: readonly Claim[]): Promise<ClaimContext["evidence"]>;
  // Codex's open sessions. Claude's are read from their files.
  codexSessions?(): Promise<Result<LiveSession[]>>;
  // The sessions of ended workers of this phase in that tree.
  endedWorkers?(commonDir: string, work: { spec: string; phase: string }, tree: string): (sessionId: string) => boolean;
  // Why a worker sent to that tree may still need it as it was: no session or claim shows it at first.
  startingWorker?(commonDir: string, tree: string): string | undefined;
}

export type Placement = { branch: string; path: string; rootNotice?: string } & (
  | { kind: "found"; freshness?: Freshness }
  | { kind: "busy"; holder: string }
  | { kind: "added"; how: AddedTree["kind"]; offline?: string; freshness?: Freshness; setup: SetupReport; bootstrap?: string }
);

// existingOnly: a babysitter needs the tree that holds the PR's code, never a fresh one. The final PR's is the
// exception: nothing else puts a tree on feat/<spec>, so its babysitter cuts or takes one over.
// onlyFor: the crew's runner; a spec owned by someone else is refused before any tree is cut.
export interface PlaceOptions {
  assigned?: string;
  existingOnly?: boolean;
  onlyFor?: string;
}

export interface Occupants {
  sessions: Result<LiveSession[]>;
  claims: HeldClaim[];
}

export interface PlaceWorld extends Occupants {
  ownSessionId?: string;
  defaultBranch: string;
  worktrees: Workspace[];
  // Read again: a fetch takes seconds, and somebody can start working meanwhile.
  occupants(): Occupants;
  startingWorker?(tree: string): string | undefined;
  activity: ReadonlyMap<string, PhaseActivity>;
  // Base first, then this checkout's own copy: a phase added on a branch isn't on base yet.
  views: SpecState[];
  // ownerOf the spec on base (where `spec.ts owner` lands), else of this checkout's copy.
  owner?: string;
  // Built from base's state (record or main), where a regroup lands (gotcha-trees-place-reads-pr-group-from-base).
  layout?: SpecLayout;
  ended?(phase: string, tree: string): (sessionId: string) => boolean;
}

export interface PlaceRequest extends PlaceOptions {
  spec: string;
  phase: string;
}

export interface PlacementDeps {
  loadWorld(spec: string): Promise<Result<PlaceWorld>>;
  addTree(name: TreeName, base: string, world: PlaceWorld): Promise<Result<Placement>>;
  hasUncommittedChanges(path: string): boolean;
  // From now on nobody removes the folder until its new session shows. Answers with why it can't be given away.
  keepFolder(path: string): string | undefined;
  fetchPublished(branch: string): Promise<Pin>;
  bringForward(folder: OpenFolder, published: Pin, stay: () => string | undefined): Freshness;
}

export async function placeTree(request: PlaceRequest, deps: PlacementDeps): Promise<Result<Placement>> {
  const { spec, phase } = request;
  const world = await deps.loadWorld(spec);
  if (!world.ok) return world;
  const { views, worktrees, sessions, claims } = world.value;
  const { layout } = world.value;
  const group = groupPhases(views, spec, phase, layout);
  if (!group.ok) return group;
  const finalPr = isFinalPrGroup(layout, group.value.prGroup);
  const ordinary = prTreeName(spec, group.value.prGroup ?? DEFAULT_PR_GROUP);
  const name = finalPr && layout?.finalPr ? { ...ordinary, branch: layout.finalPr.head } : ordinary;
  const existingOnly = request.existingOnly && !finalPr;
  const found = finalPr ? treeOnBranch(name, worktrees) : findTree(name, group.value, world.value);
  if (request.assigned && found?.path !== request.assigned)
    return { ok: false, reason: "assigned checkout changed before pickup" };
  const refused = request.onlyFor === undefined ? undefined : ownerRefusal(spec, world.value.owner, request.onlyFor, found && { branch: found.branch ?? name.branch, path: found.path });
  if (refused) return { ok: false, reason: refused };
  if (!found) return existingOnly ? { ok: false, reason: `no tree for ${name.branch}` } : deps.addTree(name, baseBranchOf(layout, group.value.prGroup, world.value.defaultBranch), world.value);
  const branch = found.branch ?? name.branch;
  const holderNow = (occupants: Occupants) => treeHolder(found.path, {
    ...occupants, worktreePaths: worktrees.map((worktree) => worktree.path), ownSessionId: world.value.ownSessionId, ended: world.value.ended?.(phase, found.path),
  }, () => deps.hasUncommittedChanges(found.path));
  const busy = (holder: TreeHolder): Result<Placement> => ({ ok: true, value: { kind: "busy", branch, path: found.path, holder: describeHolder(holder) } });
  const holder = holderNow({ sessions, claims });
  if (holder) return busy(holder);
  const removed = deps.keepFolder(found.path);
  if (removed !== undefined) return { ok: true, value: { kind: "busy", branch, path: found.path, holder: removed } };
  const published = await deps.fetchPublished(branch);
  const occupants = world.value.occupants();
  const arrived = holderNow(occupants);
  if (arrived) return busy(arrived);
  const stay = () => reasonToStay(found.path, request, world.value, occupants) ?? (deps.hasUncommittedChanges(found.path) ? "it has unsaved edits" : undefined);
  const freshness = deps.bringForward({ path: found.path, branch: found.branch }, published, stay);
  return { ok: true, value: { kind: "found", branch, path: found.path, ...(freshness.kind === "current" ? {} : { freshness }) } };
}

// Moving a folder under a worker makes other people's commits look like its own, and its saved start commit wrong.
function reasonToStay(tree: string, { assigned }: PlaceRequest, { ownSessionId, startingWorker }: PlaceWorld, { sessions, claims }: Occupants): string | undefined {
  if (assigned !== undefined || claims.some(({ claim }) => claim.workspace === tree && claim.sessionId === ownSessionId)) return "you already work here";
  return sessions.ok ? startingWorker?.(tree) : "nobody can tell who works here";
}

// The crew asks for a spec its runner may not take; deliberate sessions never pass onlyFor.
function ownerRefusal(spec: string, owner: string | undefined, onlyFor: string, tree: { branch: string; path: string } | undefined): string | undefined {
  if (owner === undefined || isOffered(owner, onlyFor)) return undefined;
  const malformed = owner === INVALID_OWNER;
  const whose = malformed ? `${spec}'s owner: is malformed` : `${spec} is ${owner}'s`;
  const refusal = `${whose}; this crew is ${onlyFor}'s. Open it in your own session instead`;
  return tree ? `${refusal}; its work so far is on ${tree.branch} in ${tree.path}. Push it or hand it to ${malformed ? "its owner" : owner}` : refusal;
}

function groupPhases(views: readonly SpecState[], spec: string, phase: string, layout: SpecLayout | undefined): Result<GroupPhases & { prGroup?: string }> {
  const claimedGroup = prClaimGroup(phase);
  if (claimedGroup?.toLowerCase() === DEFAULT_PR_GROUP) return defaultGroup(spec, claimedGroup, layout);
  if (claimedGroup !== undefined) return wholeGroup(views, spec, claimedGroup);
  const state = views.find((view) => view.phases.some((candidate) => candidate.id === phase));
  const picked = state?.phases.find((candidate) => candidate.id === phase);
  if (!state || !picked) return { ok: false, reason: `phase ${phase} is not in ${spec}` };
  const prGroup = picked.edges.pr;
  const phases = state.phases.filter((candidate) => candidate.edges.pr === prGroup).map((candidate) => candidate.id);
  return { ok: true, value: { spec, phases, ...(prGroup === undefined ? {} : { prGroup }) } };
}

function wholeGroup(views: readonly SpecState[], spec: string, prGroup: string): Result<GroupPhases & { prGroup?: string }> {
  const state = views.find((view) => view.phases.some((candidate) => candidate.edges.pr === prGroup));
  if (!state) return { ok: false, reason: `PR group ${prGroup} is not in ${spec}` };
  return { ok: true, value: { spec, phases: state.phases.filter((candidate) => candidate.edges.pr === prGroup).map((candidate) => candidate.id), prGroup } };
}

// Group `default`: the final PR's lane phases in spec-branch mode, else the phases with no `pr:`.
function defaultGroup(spec: string, prGroup: string, layout: SpecLayout | undefined): Result<GroupPhases & { prGroup?: string }> {
  const phases = layout?.finalPr?.phases ?? layout?.groups.get(DEFAULT_PR_GROUP)?.phases;
  if (!phases) return { ok: false, reason: `PR group ${prGroup} is not in ${spec}` };
  return { ok: true, value: { spec, phases: phases.map((candidate) => candidate.id), prGroup } };
}
