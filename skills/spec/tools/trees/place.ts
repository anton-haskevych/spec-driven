import type { PhaseActivity } from "../board/activity";
import type { BoardRunners } from "../board/load";
import { prClaimGroup } from "../claims/pr-claim";
import type { ClaimContext, HeldClaim } from "../claims/rules";
import type { Claim } from "../claims/claim";
import type { Result } from "../core/result";
import { prTreeName } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { baseBranchOf, branchOfBase, groupBase, type GroupBase, type SpecLayout } from "../pr/groups";
import { phasesInGroup, placeOf } from "../pr/phase-place";
import { isFinalPrGroup } from "../plan/docs/default-pr-group";
import { INVALID_OWNER, isOffered } from "../core/people";
import type { SpecState } from "../core/spec-state";
import type { Env } from "../core/env";
import type { LiveSession } from "../sessions/live";
import type { Workspace } from "../workspaces/list";
import type { Pin } from "../publish/snapshot";
import type { AddedTree } from "./acquire";
import { afterMerge } from "../pr/after-merge";
import type { DeliveryGap } from "../plan/previous-delivery";
import type { Freshness, OpenFolder, PinnedBranch, Stay } from "./freshness";
import { prepareRestart, startAgain, type RestartPorts } from "./restart-merged";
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
  // The folder a crew sent the caller to. Until its claim that folder is compared with its launch.
  assigned?: string;
  hasClaimed?: boolean;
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
  // Asked only about a merged branch. It reads the record's history.
  deliveryGap?(): DeliveryGap | undefined;
  ended?(phase: string, tree: string): (sessionId: string) => boolean;
}

export interface PlaceRequest extends PlaceOptions {
  spec: string;
  phase: string;
}

export interface PlacementDeps extends RestartPorts {
  loadWorld(spec: string): Promise<Result<PlaceWorld>>;
  addTree(name: TreeName, base: string, world: PlaceWorld): Promise<Result<Placement>>;
  hasUncommittedChanges(path: string): boolean;
  // From now on nobody removes the folder until its new session shows. Answers with why it can't be given away.
  keepFolder(path: string): string | undefined;
  bringForward(folder: OpenFolder, published: Pin, stay: () => Stay | undefined): Freshness;
  // For a setup or check phase, after bringForward. `published`: its own branch.
  followBase(folder: OpenFolder, base: PinnedBranch, published: Pin, stay: () => Stay | undefined): Freshness;
}

export async function placeTree(request: PlaceRequest, deps: PlacementDeps): Promise<Result<Placement>> {
  const { spec, phase } = request;
  const world = await deps.loadWorld(spec);
  if (!world.ok) return world;
  const { worktrees, sessions, claims, layout, defaultBranch } = world.value;
  const spot = spotOf(world.value, spec, phase);
  if (!spot.ok) return spot;
  const { name, isFinalPr, isOwn } = spot.value;
  const existingOnly = request.existingOnly && !isFinalPr;
  const found = isFinalPr || isOwn ? treeOnBranch(name, worktrees) : findTree(name, spot.value, world.value);
  if (request.assigned && found?.path !== request.assigned)
    return { ok: false, reason: "assigned checkout changed before pickup" };
  const refused = request.onlyFor === undefined ? undefined : ownerRefusal(spec, world.value.owner, request.onlyFor, found && { branch: found.branch ?? name.branch, path: found.path });
  if (refused) return { ok: false, reason: refused };
  if (!found && existingOnly) return { ok: false, reason: `no tree for ${name.branch}` };
  const mayRestart = (branch: string) => startsAgain(spot.value, branch, world.value);
  if (!found) {
    const added = await (isOwn ? addOwnTree(name, branchOfBase(spot.value.base, defaultBranch), world.value, deps)
      : deps.addTree(name, baseBranchOf(layout, spot.value.prGroup, defaultBranch), world.value));
    return mayRestart(name.branch) ? restartAdded(added, defaultBranch, deps) : added;
  }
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
  const folder = { path: found.path, branch: found.branch };
  const restart = mayRestart(branch) ? await prepareRestart(folder, defaultBranch, deps) : undefined;
  const base = isOwn && !restart ? await pinnedBase(branchOfBase(spot.value.base, defaultBranch), defaultBranch, deps) : undefined;
  const occupants = world.value.occupants();
  const arrived = holderNow(occupants);
  if (arrived) return busy(arrived);
  const stay = (): Stay | undefined => reasonToStay(found.path, request, world.value, occupants, restart !== undefined)
    ?? (deps.hasUncommittedChanges(found.path) ? { kind: "edits", why: "it has unsaved edits" } : undefined);
  const own = deps.bringForward(folder, published, stay);
  const next = restart ? () => startAgain(folder, restart, stay, deps) : base && (() => deps.followBase(folder, base, published, stay));
  const freshness = next && hasItsOwn(own) ? both(own, next()) : own;
  return { ok: true, value: { kind: "found", branch, path: found.path, ...(freshness.kind === "current" ? {} : { freshness }) } };
}

// Its branch is where origin has it. One that lacks commits of origin could not be pushed after the next move.
const hasItsOwn = ({ kind }: Freshness) => kind === "current" || kind === "moved";

// A babysitter follows one PR, and its folder is no place for the next one.
function startsAgain({ phase, name, base, prGroup }: Spot, branch: string, { layout, deliveryGap }: PlaceWorld): boolean {
  return phase !== undefined && afterMerge({ branch, place: { name, base, ...(prGroup !== undefined && { prGroup }) }, layout, gap: () => deliveryGap?.() }).kind === "starts again";
}

// The branch was there before its folder, and its PR can be merged since.
async function restartAdded(added: Result<Placement>, defaultBranch: string, deps: PlacementDeps): Promise<Result<Placement>> {
  if (!added.ok || added.value.kind !== "added" || (added.value.freshness && !hasItsOwn(added.value.freshness))) return added;
  const folder = { path: added.value.path, branch: added.value.branch }, nobody = () => undefined;
  const restart = await prepareRestart(folder, defaultBranch, deps);
  if (!restart) return added;
  const own = deps.bringForward(folder, await deps.fetchPublished(folder.branch), nobody);
  const freshness = hasItsOwn(own) ? both(own, startAgain(folder, restart, nobody, deps)) : own;
  return freshness.kind === "current" ? added : { ok: true, value: { ...added.value, freshness } };
}

// A branch left by a deleted folder, or taken over from origin, can be as old as a folder that stood there.
async function addOwnTree(name: TreeName, baseBranch: string, world: PlaceWorld, deps: PlacementDeps): Promise<Result<Placement>> {
  const base = await pinnedBase(baseBranch, world.defaultBranch, deps);
  const added = await deps.addTree(name, base.branch, world);
  if (!added.ok || added.value.kind !== "added" || added.value.how === "created" || added.value.freshness) return added;
  const freshness = deps.followBase({ path: added.value.path, branch: name.branch }, base, await deps.fetchPublished(name.branch), () => undefined);
  return freshness.kind === "current" ? added : { ok: true, value: { ...added.value, freshness } };
}

// Origin deletes a shared branch once its PR is merged. What it had is on the default branch then.
async function pinnedBase(branch: string, defaultBranch: string, deps: PlacementDeps): Promise<PinnedBranch> {
  const tip = await deps.fetchPublished(branch);
  return !tip.ok && tip.absent && branch !== defaultBranch ? { branch: defaultBranch, tip: await deps.fetchPublished(defaultBranch) } : { branch, tip };
}

function both(first: Freshness, then: Freshness): Freshness {
  if (then.kind === "current") return first;
  return first.kind === "moved" && then.kind === "moved" ? { kind: "moved", commits: first.commits + then.commits } : then;
}

// Moving a folder under a worker makes other people's commits look like its own, and its saved start commit wrong. On a branch
// that has to start again the work goes on nowhere else, so there whoever holds the phase asked for the move. Nobody else
// can be sent to the folder of a worker that has claimed.
function reasonToStay(tree: string, { assigned, hasClaimed }: PlaceRequest, { ownSessionId, startingWorker }: PlaceWorld, { sessions, claims }: Occupants, startsAgain: boolean): Stay | undefined {
  const isSent = assigned !== undefined, isOwn = claims.some(({ claim }) => claim.workspace === tree && claim.sessionId === ownSessionId);
  if (isSent ? !hasClaimed || !startsAgain : isOwn && !startsAgain) return { kind: "own work", why: "you already work here" };
  const why = !sessions.ok ? "nobody can tell who works here" : isSent ? undefined : startingWorker?.(tree);
  return why === undefined ? undefined : { kind: "others", why };
}

// The crew asks for a spec its runner may not take; deliberate sessions never pass onlyFor.
function ownerRefusal(spec: string, owner: string | undefined, onlyFor: string, tree: { branch: string; path: string } | undefined): string | undefined {
  if (owner === undefined || isOffered(owner, onlyFor)) return undefined;
  const malformed = owner === INVALID_OWNER;
  const whose = malformed ? `${spec}'s owner: is malformed` : `${spec} is ${owner}'s`;
  const refusal = `${whose}; this crew is ${onlyFor}'s. Open it in your own session instead`;
  return tree ? `${refusal}; its work so far is on ${tree.branch} in ${tree.path}. Push it or hand it to ${malformed ? "its owner" : owner}` : refusal;
}

// `phase`: absent for the claim of a whole PR.
type Spot = GroupPhases & { name: TreeName; base: GroupBase; phase?: string; prGroup?: string; isOwn: boolean; isFinalPr: boolean };

function spotOf({ views, layout }: PlaceWorld, spec: string, phase: string): Result<Spot> {
  const claimedGroup = prClaimGroup(phase);
  if (claimedGroup !== undefined) return groupSpot(claimedGroup.toLowerCase() === DEFAULT_PR_GROUP ? defaultGroup(spec, claimedGroup, layout) : wholeGroup(views, spec, claimedGroup), layout);
  const state = views.find((view) => view.phases.some((candidate) => candidate.id === phase));
  const picked = state?.phases.find((candidate) => candidate.id === phase);
  if (!state || !picked) return { ok: false, reason: `phase ${phase} is not in ${spec}` };
  const { name, base, phases, isOwn, prGroup } = placeOf(state, layout, picked);
  return isOwn ? { ok: true, value: { spec, phases, name, base, phase, isOwn, isFinalPr: false } } : groupSpot({ ok: true, value: { spec, phases, phase, ...(prGroup !== undefined && { prGroup }) } }, layout);
}

function groupSpot(group: Result<GroupPhases & { phase?: string; prGroup?: string }>, layout: SpecLayout | undefined): Result<Spot> {
  if (!group.ok) return group;
  const { spec, prGroup } = group.value, isFinalPr = isFinalPrGroup(layout, prGroup);
  const ordinary = prTreeName(spec, prGroup ?? DEFAULT_PR_GROUP);
  return { ok: true, value: { ...group.value, isOwn: false, isFinalPr, base: groupBase(layout, prGroup), name: isFinalPr && layout?.finalPr ? { ...ordinary, branch: layout.finalPr.head } : ordinary } };
}

function wholeGroup(views: readonly SpecState[], spec: string, prGroup: string): Result<GroupPhases & { prGroup?: string }> {
  const state = views.find((view) => view.phases.some((candidate) => candidate.edges.pr === prGroup));
  if (!state) return { ok: false, reason: `PR group ${prGroup} is not in ${spec}` };
  return { ok: true, value: { spec, phases: phasesInGroup(state, prGroup), prGroup } };
}

// Group `default`: the final PR's lane phases in spec-branch mode, else the phases with no `pr:`.
function defaultGroup(spec: string, prGroup: string, layout: SpecLayout | undefined): Result<GroupPhases & { prGroup?: string }> {
  const phases = layout?.finalPr?.phases ?? layout?.groups.get(DEFAULT_PR_GROUP)?.phases;
  if (!phases) return { ok: false, reason: `PR group ${prGroup} is not in ${spec}` };
  return { ok: true, value: { spec, phases: phases.map((candidate) => candidate.id), prGroup } };
}
