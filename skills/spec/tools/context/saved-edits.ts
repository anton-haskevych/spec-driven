import { ago, stamp } from "../board/cells";
import { counted } from "../core/counted";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { phaseFolders } from "../sessions/phase-folders";
import { leftOutNames } from "../sessions/saved-edits-rules";
import { sameHost } from "../sessions/session-doc";
import { readCopies, type CopyRef, type FoundCopy } from "../sync/read-copies";
import { fromHub } from "../workspaces/clone-hub";
import { canonicalPath } from "../workspaces/list";

// The unsaved work that others left on a phase, and one's own of another folder.

export interface CopiesHere {
  copies: FoundCopy[];
  // Why nobody can say whether there are any.
  problem?: string;
}

// Not this folder's own, and not what was restored here already.
export function copiesFor(git: Git, phases: readonly string[], listed: Result<CopyRef[]>, host: string): CopiesHere {
  const read = listed.ok ? readCopies(git, listed.value.filter(({ phase }) => phases.includes(phase))) : listed;
  if (!read.ok) return { copies: [], problem: `Whether somebody left unsaved edits was not checked: ${read.reason}.` };
  if (!read.value.length) return { copies: [] };
  const top = git.out(["rev-parse", "--show-toplevel"]), here = top.ok ? canonicalPath(top.value) : "", rows = fromHub(git, phaseFolders), restored = new Set(rows?.ok ? rows.value.filter((row) => row.folder === here).flatMap((row) => row.restored) : []);
  return { copies: read.value.filter((copy) => !restored.has(copy.sha) && !(copy.cwd === here && sameHost(copy.host, host))) };
}

export function copyLine(spec: string, copy: FoundCopy, me: string | undefined, now: Date): string {
  const { phase, person, host, cwd, at, files, commits, leftOut, during } = copy, when = new Date(at);
  const what = [...(files ? [counted(files, "edited file")] : []), ...(commits ? [`${counted(commits, "commit")} that ${commits === 1 ? "is" : "are"} not on the branch`] : [])].join(" and ") || "nothing that could be copied";
  return [`${person === me ? "Your" : `${person}'s`} unsaved work on phase ${phase} from ${cwd} on ${host}, as of ${stamp(when)} (${ago(when, now)} ago): ${what}${during ? `, in the middle of a ${during}` : ""}.`,
    ...(leftOut.length ? [`Not in it: ${leftOutNames(leftOut)}.`] : []),
    `Ask once whether to restore it, before the first edit: \`edits restore ${spec} ${phase}\`.`].join(" ");
}
