import { phaseFinished } from "../core/spec-completion";
import type { PrDoc } from "../plan/docs/pr-doc";
import { continuedSpec } from "./naming";
import { laneOf } from "../pr/lane";
import type { SpecLayout } from "../pr/groups";
import type { Workspace } from "../workspaces/list";

export interface TreeFacts {
  worktree: Workspace;
  // HEAD is an ancestor of origin/<default>: merged or never diverged.
  inBase: boolean;
  // Under the root `trees place` uses. Folders other tools make (an Orca chat's, a Codex task's) are theirs to remove.
  placed: boolean;
  // A commit was made on the branch here, or it was pushed under its own name: base ancestry then means merged,
  // not a fresh branch that never left the default one.
  carriesWork: boolean;
  busy?: string;
  lane?: LaneTreeFacts;
  own?: OwnTreeFacts;
}

// The folder of one finished setup or check phase. Its branch never merges, so nothing else says that it can go.
export interface OwnTreeFacts {
  isOnOrigin: boolean;
  hasUnpublishedDocs: boolean;
}

// A tree on a lane branch (oversee-one-spec), or on a group whose document reads merged.
export interface LaneInfo {
  spec: string;
  // Set while the spec is in spec-branch mode: feat/<spec>.
  specBranch?: string;
  laneOpen: boolean;
  // The lane document's PR, once it reads merged (Phase 5 copies the final PR there).
  mergedPr?: number;
}

export interface LaneTreeFacts extends LaneInfo {
  published: boolean;
}

export interface MergedHead {
  number: number;
  head: string;
}

export interface PruneCandidate {
  head: string;
  path: string;
  branch?: string;
  evidence: string;
}

// Squash merges leave the branch outside base, so a merged PR whose head is this tree's HEAD counts too.
// Either way every local commit is on origin: nothing unpushed is ever pruned. Edits aren't checked here
// (a clean check stats every file of every tree, ~9 s on CRM). Check index flags and visible edits at removal.
export function pruneCandidates(trees: readonly TreeFacts[], mergedHeads: ReadonlyMap<string, readonly MergedHead[]> | undefined, defaultBranch: string): PruneCandidate[] {
  return trees.flatMap(({ worktree, inBase, placed, carriesWork, busy, lane, own }) => {
    if (busy || !placed || lane?.laneOpen) return [];
    const branch = worktree.branch;
    const pr = branch ? mergedHeads?.get(branch)?.find((merged) => merged.head === worktree.head) : undefined;
    const evidence = inBase && carriesWork ? `in origin/${defaultBranch}` : pr ? `#${pr.number} merged` : lane ? laneEvidence(lane) : own?.isOnOrigin && !own.hasUnpublishedDocs ? `finished, its documents in origin/${defaultBranch}` : undefined;
    return evidence ? [{ head: worktree.head, path: worktree.path, ...(branch ? { branch } : {}), evidence }] : [];
  });
}

function laneEvidence(lane: LaneTreeFacts): string | undefined {
  if (!lane.published) return undefined;
  if (lane.mergedPr !== undefined) return `#${lane.mergedPr} merged`;
  return lane.specBranch && !lane.laneOpen ? `lane in origin/${lane.specBranch}` : undefined;
}

// Which spec's finished work a branch has. By its published group, never by the beginning of its name: a branch can have
// work for a later phase after its PR was merged. Known without a spec: somebody may still need it.
export function finishedWork(layouts: ReadonlyMap<string, SpecLayout>, prDocs: (spec: string) => readonly PrDoc[] | undefined): (branch: string) => { isKnown: boolean; spec?: string } {
  const owners = new Map<string, string | undefined>();
  for (const [spec, { groups, ownPlaces, finalPr }] of layouts) {
    for (const { branch, phase } of ownPlaces.values()) owners.set(branch, phaseFinished(phase) ? spec : undefined);
    for (const { branch, phases } of groups.values()) owners.set(branch, !owners.has(branch) && phases.length > 0 && phases.every(phaseFinished) ? spec : undefined);
    if (finalPr) owners.set(finalPr.head, finalPr.phases.every(phaseFinished) && prDocs(spec)?.some(({ branch, state }) => branch === finalPr.head && state === "merged") ? spec : undefined);
  }
  return (branch) => {
    const spec = owners.get(branch);
    if (owners.has(branch)) return { isKnown: true, ...(spec !== undefined && { spec }) };
    // A shared branch that another one replaced. Its PR was merged by then.
    const earlier = continuedSpec(branch);
    return earlier !== undefined && layouts.has(earlier) ? { isKnown: true, spec: earlier } : { isKnown: false };
  };
}

// The branch of every finished setup and check phase, with the one its spec's lanes meet on.
export function finishedOwnBranches(layouts: ReadonlyMap<string, SpecLayout>): Map<string, { shared?: string }> {
  return new Map([...layouts.values()].flatMap(({ ownPlaces, finalPr }) => [...ownPlaces.values()].filter(({ phase }) => phaseFinished(phase))
    .map(({ branch }) => [branch, finalPr ? { shared: finalPr.head } : {}] as const)));
}

// Never by ancestry against main alone (squash merges): a lane is found through its spec's layout and documents.
export function laneBranches(layouts: ReadonlyMap<string, SpecLayout>, prDocs: (spec: string) => readonly PrDoc[] | undefined): Map<string, LaneInfo> {
  const lanes = new Map<string, LaneInfo>();
  for (const [spec, layout] of layouts) {
    const docs = prDocs(spec) ?? [];
    for (const [group, { branch, phases }] of layout.groups) {
      const doc = docs.find((candidate) => candidate.group === group);
      const mergedPr = doc?.state === "merged" ? doc.number : undefined;
      const specBranch = laneOf(layout, branch) === undefined ? undefined : layout.finalPr?.head;
      if (specBranch === undefined && mergedPr === undefined) continue;
      lanes.set(branch, { spec, ...(specBranch ? { specBranch } : {}), laneOpen: !phases.every(phaseFinished), ...(mergedPr === undefined ? {} : { mergedPr }) });
    }
  }
  return lanes;
}
