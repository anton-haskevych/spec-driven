import type { HeldClaim } from "../claims/rules";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { read } from "../hub/open";
import type { OwnPlace } from "../pr/groups";
import { phaseFoldersIn } from "../sessions/phase-folders";
import { ownTreeFacts } from "../trees/own-tree-facts";
import { uncommitted } from "../workspaces/changes";
import { fromHub } from "../workspaces/clone-hub";
import { loadWorkspaces } from "../workspaces/list";
import type { LandedWork } from "./landed-work";
import type { OriginTips } from "./origin-branches";
import type { Pick } from "./pick";

// Whether the work of a finished setup or check phase arrived: its branch on origin and its documents on main. No PR carries
// it, so nothing else would notice what stayed here.

export interface OwnWork extends Pick {
  place: OwnPlace;
  // The default branch. Undefined: nobody can tell which one it is.
  main: string | undefined;
  origin: OriginTips;
  // What the shared branch had when its PRs were merged.
  mergedShared: readonly string[];
  // The project keeps its documents on main.
  publishesDocs: boolean;
  claims: readonly HeldClaim[];
}

interface Here { head: string; folder?: string }

const unknown = (reason: string): LandedWork => ({ kind: "unknown", reason });
const UNFINISHED: LandedWork = { kind: "unfinished", missing: "finish" };

// `placeHere`: from ownPlacesHere, which reads the folders once for all phases.
export function ownPlaceLanded(git: Git, work: OwnWork, placeHere: ReturnType<typeof ownPlacesHere>): LandedWork {
  const { spec, phase, place, publishesDocs, claims } = work;
  // A claim goes back only after everything its session saved is on origin.
  if (claims.some(({ claim }) => claim.spec === spec && claim.phase === phase)) return unknown("a session still has it, or what that one saved is being sent");
  const here = placeHere(place.branch);
  if (!here.ok) return unknown(here.reason);
  // Cleanup takes the folder and the branch once everything arrived.
  if (!here.value) return { kind: "landed" };
  const { head, folder } = here.value;
  if (publishesDocs && folder !== undefined) {
    const edits = uncommitted(git, folder);
    if (!edits.ok) return unknown(edits.reason);
    if (edits.value.paths.some(isSpecDocPath)) return UNFINISHED;
  }
  const published = readPublished(git, work);
  if (!published.ok) return unknown(published.reason);
  const { isOnOrigin, hasUnpublishedDocs } = ownTreeFacts(git, { branch: place.branch, head }, published.value);
  if (!isOnOrigin) return isBeingSent(git, work) ? unknown("its commits are being sent") : UNFINISHED;
  return publishesDocs && hasUnpublishedDocs ? UNFINISHED : { kind: "landed" };
}

// A branch that origin lacks is an answer. One that nobody could read is none.
function readPublished(git: Git, { place, main, origin, mergedShared }: OwnWork): Result<Parameters<typeof ownTreeFacts>[2]> {
  if (main === undefined) return { ok: false, reason: "nobody can tell the default branch" };
  const shared = place.base.kind === "spec-branch" ? place.base.branch : undefined;
  const wanted = [place.branch, ...shared === undefined ? [] : [shared]];
  const listed = origin.tips(wanted.map((name) => "refs/heads/" + name));
  if (!listed.ok) return listed;
  const tips = new Map<string, string>();
  for (const name of [main, ...wanted.filter((name) => listed.value.has("refs/heads/" + name))]) {
    const tip = origin.tip(name);
    if (!tip.ok) return { ok: false, reason: `cannot read ${name} on origin (${tip.reason})` };
    tips.set(name, tip.value);
  }
  return { ok: true, value: { main: tips.get(main)!, ...(shared !== undefined && { shared }), mergedShared, tipOf: (name) => tips.get(name) } };
}

// The sender still has its folder on the list. It brings commits to their branch, and no documents to main.
const isBeingSent = (git: Git, { spec, phase }: Pick): boolean => fromHub(git, (hub, project) => {
  const asked = read(hub, (db) => phaseFoldersIn(db, project, true));
  return asked.ok && asked.value.some((row) => row.spec === spec && row.phase === phase);
}) ?? false;

// Where the branch of such a phase stands on this computer, in its folder or without one. Undefined: it is not here.
export function ownPlacesHere(git: Git): (branch: string) => Result<Here | undefined> {
  let listed: ReturnType<typeof loadWorkspaces> | undefined;
  return (branch) => {
    listed ??= loadWorkspaces(git);
    if (!listed.ok) return listed;
    const tree = listed.value.find((each) => each.branch === branch && !each.prunable);
    if (tree) return { ok: true, value: { head: tree.head, folder: tree.path } };
    const left = git.run(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`]);
    return { ok: true, value: left.code === 0 ? { head: left.stdout.trim() } : undefined };
  };
}
