import { ago, stamp } from "../board/cells";
import { counted } from "../core/counted";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { phaseFolders } from "../sessions/phase-folders";
import { leftOutNames } from "../sessions/saved-edits-rules";
import { sameHost } from "../sessions/session-doc";
import type { FoundCopy } from "../sync/read-copies";
import { fromHub } from "../workspaces/clone-hub";
import { folderId } from "../workspaces/folder-id";
import { canonicalPath } from "../workspaces/list";

// The unsaved work that others left on a phase, and one's own of another folder.

export interface CopiesHere {
  copies: FoundCopy[];
  activity: FoundCopy[];
  // Why nobody can say whether there are any.
  problem?: string;
}

// Not the one with what is in this very folder, and none that was restored or turned down here already.
export function copiesFor(git: Git, read: Result<FoundCopy[]>, host: string): CopiesHere {
  if (!read.ok) return { copies: [], activity: [], problem: `Whether somebody left unsaved edits was not checked: ${read.reason}.` };
  if (!read.value.length) return { copies: [], activity: [] };
  const top = git.out(["rev-parse", "--show-toplevel"]), here = top.ok ? canonicalPath(top.value) : "", made = folderId(here), found = fromHub(git, phaseFolders), rows = found?.ok ? found.value.filter((row) => row.folder === here) : [];
  const settled = new Set(rows.flatMap((row) => row.restored)), aside = new Set(rows.flatMap((row) => row.aside.map(({ sha }) => sha)));
  const isInHere = ({ sha, cwd, host: from, made: madeThen }: FoundCopy) => cwd === here && sameHost(from, host) && madeThen === made && !aside.has(sha);
  return { activity: read.value, copies: read.value.filter((copy) => !settled.has(copy.sha) && !isInHere(copy)) };
}

export function copyOf(copy: FoundCopy, { phase, session, host, person }: Pick<FoundCopy, "phase" | "session" | "host" | "person">): boolean {
  return copy.phase === phase && copy.session === session && copy.person === person && sameHost(copy.host, host);
}

export function copyLine(spec: string, copy: FoundCopy, me: string | undefined, now: Date): string {
  const { phase, person, host, cwd, at, files, commits, leftOut, during } = copy, when = new Date(at);
  const what = [...(files ? [counted(files, "edited file")] : []), ...(commits ? [`${counted(commits, "commit")} that ${commits === 1 ? "is" : "are"} not on the branch`] : [])].join(" and ") || "nothing that could be copied";
  return [`${person === me ? "Your" : `${person}'s`} unsaved work on phase ${phase} from ${cwd} on ${host}, as of ${stamp(when)} (${ago(when, now)} ago): ${what}${during ? `, in the middle of a ${during}` : ""}.`,
    ...(leftOut.length ? [`Not in it: ${leftOutNames(leftOut)}.`] : []),
    `Ask once whether to restore it, before the first edit: \`edits restore ${spec} ${phase}\`, or \`edits discard ${spec} ${phase}\` when nobody wants it.`].join(" ");
}

export const notHereLine = (spec: string, phase: string): string =>
  `Somebody left unsaved work on phase ${phase}, and it is still on its way to this computer. Once you have the phase, \`edits restore ${spec} ${phase}\` gets it.`;
