import { existsSync } from "node:fs";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { isJournalPath } from "../core/spec-folders";
import type { Placement } from "../trees/place";
import { uncommitted } from "../workspaces/changes";
import { workedOn, type ClosedWork } from "./closed-work";
import type { Pick } from "./pick";

const SHOWN = 5;
export const files = (count: number) => count + (count === 1 ? " file" : " files");
// A path is somebody else's text. It stays on one line.
const plain = (path: string) => path.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "?").slice(0, 200);

export function unsavedNotice(unsaved: readonly string[]): string | undefined {
  // Nobody is asked to commit a journal.
  const paths = unsaved.filter((path) => !isJournalPath(path));
  if (!paths.length) return;
  const more = paths.length > SHOWN ? ", …" : "";
  return "Unsaved edits from an earlier worker: " + files(paths.length) + " (" + paths.slice(0, SHOWN).map(plain).join(", ") + more
    + "). Read them before you change anything. Keep, finish or revert them on purpose. Commit or revert them before merge-back, which needs a clean folder.";
}

export function unseenInCloud(cwd: string, runner: Runner): string | undefined {
  const edits = existsSync(cwd) ? uncommitted(gitAt(cwd, runner)) : undefined;
  if (!edits) return undefined;
  const paths = edits.ok ? edits.value.paths.filter((path) => !isJournalPath(path)) : [];
  if (edits.ok && !paths.length) return undefined;
  return edits.ok ? `${files(paths.length)} with unsaved edits in ${cwd} (${paths.slice(0, SHOWN).map(plain).join(", ")}${paths.length > SHOWN ? ", …" : ""}), and nobody there can see them. They have to be committed or dropped first` : edits.reason;
}

export function recreatedNotice(placement: Placement): string | undefined {
  if (placement.kind !== "added" || placement.how === "created") return;
  const source = placement.how === "took-over" ? "the published branch " : "the branch ";
  return "This folder was made again from " + source + placement.branch + ". Its commits are here. Edits that an earlier worker never committed are gone."
    + (placement.offline ? " Origin could not be read, so newer commits may be missing." : "");
}

// Why this phase may not start in that folder: the last worker there was on another phase and left edits. Untracked
// files of a phase that landed do not count, because merge-back lets them stay.
export function foreignEdits(work: Pick, cwd: string, closed: ClosedWork, unfinished: (other: Pick) => boolean, runner: Runner): string | undefined {
  const last = closed.lastIn(cwd);
  if (last?.kind !== "execute" || workedOn(last, work) || !existsSync(cwd)) return;
  const other = { spec: last.spec, phase: last.target };
  const edits = uncommitted(gitAt(cwd, runner));
  if (!edits.ok) return edits.reason;
  const { paths, tracked } = edits.value;
  const open = unfinished(other);
  if (!paths.length || (!open && !tracked.length)) return;
  return files(paths.length) + " with unsaved edits of " + other.spec + " execute " + other.phase + " in " + cwd
    + (open ? ", which continues there first. " : ", whose worker ended. ")
    + "To start anyway: crew launch execute " + work.spec + " " + work.phase + ' --note "<what to do with those edits>"';
}
