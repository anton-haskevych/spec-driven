import { existsSync } from "node:fs";
import type { Runner } from "../core/run";
import type { Placement } from "../trees/place";
import { unsavedEdits } from "../trees/uncommitted";
import { isLaunchOf, type ClosedWork } from "./closed-work";
import type { Pick } from "./pick";

const SHOWN = 5;
export const files = (count: number) => count + (count === 1 ? " file" : " files");
// A path is somebody else's text. It stays on one line.
const plain = (path: string) => path.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "?").slice(0, 200);

export function unsavedNotice(paths: readonly string[]): string | undefined {
  if (!paths.length) return;
  const more = paths.length > SHOWN ? ", …" : "";
  return "Unsaved edits from an earlier worker: " + files(paths.length) + " (" + paths.slice(0, SHOWN).map(plain).join(", ") + more
    + "). Read them before you change anything. Keep, finish or revert them on purpose. Commit or revert them before merge-back, which needs a clean folder.";
}

export function recreatedNotice(placement: Placement): string | undefined {
  if (placement.kind !== "added" || placement.how === "created") return;
  const source = placement.how === "took-over" ? "the published branch " : "the branch ";
  return "This folder was made again from " + source + placement.branch + ". Its commits are here. Edits that an earlier worker never committed are gone."
    + (placement.offline ? " Origin could not be read, so newer commits may be missing." : "")
    + (placement.diverged ? " The branch on origin has commits that this folder lacks. Merge origin/" + placement.branch + " before you change anything." : "");
}

// Why this phase may not start in that folder: the last worker there was on another phase and left edits. Untracked
// files of a phase that landed do not count, because merge-back lets them stay.
export function foreignEdits(work: Pick, cwd: string, closed: ClosedWork, unfinished: (other: Pick) => boolean, runner: Runner): string | undefined {
  const last = closed.lastIn(cwd);
  if (last?.target.kind !== "execute" || isLaunchOf(last, work) || !existsSync(cwd)) return;
  const other = { spec: last.target.spec, phase: last.target.id };
  const edits = unsavedEdits(cwd, runner);
  if (!edits.ok) return edits.reason;
  const { paths, tracked } = edits.value;
  const open = unfinished(other);
  if (!paths.length || (!open && !tracked)) return;
  return files(paths.length) + " with unsaved edits of " + other.spec + " execute " + other.phase + " in " + cwd
    + (open ? ", which continues there first. " : ", whose worker ended. ")
    + "To start anyway: crew launch execute " + work.spec + " " + work.phase + ' --note "<what to do with those edits>"';
}
