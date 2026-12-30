import { originTip } from "../core/local-commits";
import type { Git } from "../core/git";
import { previewPaths } from "../core/preview-paths";
import type { Result } from "../core/result";
import type { OwnPlace, SpecLayout } from "../pr/groups";
import { pathsOutsideSpecDocs } from "../publish/push";
import { ownCommitPaths } from "../workspaces/changes";
import { files } from "./left-work";
import type { LandedWork } from "./landed-work";
import type { OwnWork } from "./own-place-landed";

// What an overseer hears of a finished setup or check phase: what was seen or done, and what stays behind.

const LONGEST_EVIDENCE = 300;

interface Finished {
  spec: string;
  layout: SpecLayout;
  place: OwnPlace;
  tasks: readonly { evidence?: string }[];
  landed: LandedWork;
  // Where the work of its last worker ends.
  head: string | undefined;
}

export function finishedLine(git: Git, { spec, layout, place, tasks, landed, head }: Finished, history: Pick<OwnWork, "main" | "mergedShared">): string {
  const seen = tasks.flatMap(({ evidence }) => evidence?.trim() ? [inShort(evidence)] : []);
  const left = head === undefined ? undefined : leftovers(git, head, { layout, place, ...history });
  const isOne = left?.ok && left.value.length === 1;
  return [`${spec} ${place.phase.id} finished`, ...new Set(seen), ...landed.kind === "unknown" ? [`not all of it is known to be on origin yet (${landed.reason})`] : [],
    ...left && !left.ok ? [`other files on ${place.branch} can't be listed (${left.reason})`] : [],
    ...left?.ok && left.value.length ? [`${files(left.value.length)} ${isOne ? "stays" : "stay"} on ${place.branch} and ${isOne ? "doesn't" : "don't"} ship: ${previewPaths(left.value)}. Next: add a code phase to keep ${isOne ? "it" : "them"}`] : []].join(" · ");
}

function inShort(evidence: string): string {
  const line = evidence.trim().replace(/\s+/g, " ");
  return line.length > LONGEST_EVIDENCE ? line.slice(0, LONGEST_EVIDENCE) + "…" : line;
}

// What the branch's own commits changed beside the documents. What a merge or a fast-forward brought in is on main, on another
// branch of the spec, or was in a PR that merged.
function leftovers(git: Git, head: string, { layout, place, main, mergedShared }: Pick<Finished, "layout" | "place"> & Pick<OwnWork, "main" | "mergedShared">): Result<string[]> {
  const released = main === undefined ? undefined : originTip(git, main);
  // Without it everything the project has would count as this phase's own.
  if (!released?.ok) return { ok: false, reason: "the default branch of origin is not known here" };
  const others = new Set([...layout.finalPr ? [layout.finalPr.head] : [], ...[...layout.groups.values(), ...layout.ownPlaces.values()].map(({ branch }) => branch)]);
  others.delete(place.branch);
  const tips = [...others].flatMap((branch) => { const tip = originTip(git, branch); return tip.ok ? [tip.value] : []; });
  const paths = ownCommitPaths(git, head, [released.value, ...tips, ...mergedShared]);
  return paths.ok ? { ok: true, value: pathsOutsideSpecDocs(paths.value) } : paths;
}
