import type { LeftOut } from "./saved-copy";

// What a session is told about its unsaved work. Each fact comes once, and again when it is another one.

export interface Told {
  isCopied?: true;
  leftOut?: string[];
  // What was last in the way of the copy, and of its commits.
  problem?: string;
  stays?: string;
}

export interface Looked {
  // `edited`: there are edits in it. Absent: there was nothing to copy.
  copy?: { edited: boolean; leftOut: readonly LeftOut[] };
  // Why nothing could be copied now. `since`: the remote doesn't answer, and this is the first turn it lacks.
  problem?: { reason: string; since?: number };
  stays?: InTheWay;
}

// Why commits don't go to their branch by themselves. `ifCopied`: what is true of them only once the copy arrived.
export interface InTheWay { reason: string; ifCopied: string }

export const SAFE = "Until then they are safe on origin, in the copy of your unsaved work.";
const ONLY_HERE = "Until then they are only on this computer.";

export const LATE_MS = 5 * 60_000;
const NO_ANSWER = "no answer";
const MOST_NAMES = 5;

export function whatToTell(told: Told, { copy, problem, stays }: Looked, now: number): { told: Told; lines: string[] } {
  const names = copy?.leftOut.map(({ path }) => path) ?? [], fresh = copy?.leftOut.filter(({ path }) => !told.leftOut?.includes(path)) ?? [];
  const isSoon = problem?.since !== undefined && now - problem.since < LATE_MS;
  const said = problem && !isSoon ? problem.since === undefined ? problem.reason : NO_ANSWER : undefined;
  const isFirst = !!copy?.edited && !told.isCopied;
  return {
    told: {
      ...((told.isCopied || isFirst) && { isCopied: true as const }),
      ...(problem ? told.leftOut && { leftOut: told.leftOut } : names.length > 0 && { leftOut: names }),
      ...(problem && (said ?? told.problem) !== undefined && { problem: said ?? told.problem }),
      ...((stays ?? (problem && told.stays)) !== undefined && { stays: stays?.reason ?? told.stays }),
    },
    lines: [
      ...(isFirst ? ["Edits you didn't commit are copied to origin when a turn ends, so another person or computer can go on with them. Your folder and your branch stay as they are."] : []),
      ...(fresh.length ? [`Not in the copy of your edits, and so only on this computer: ${leftOutNames(fresh)}.`] : []),
      ...(said !== undefined && said !== told.problem ? [problem?.since === undefined ? `Your unsaved work could not be copied to origin and is only on this computer: ${said}.`
        : `Origin doesn't answer. What you did since ${new Date(problem.since).toTimeString().slice(0, 5)} is only on this computer and leaves by itself later.`] : []),
      ...(stays && stays.reason !== told.stays ? [[stays.reason, ...(copy ? [stays.ifCopied] : problem ? [ONLY_HERE] : [])].join(" ")] : []),
    ],
  };
}

const firstOf = (names: readonly string[]): string => [...names.slice(0, MOST_NAMES), ...(names.length > MOST_NAMES ? [`${names.length - MOST_NAMES} more`] : [])].join(", ");

// For the session in whose folder they were: it knows whether that was on purpose.
export const lostWords = (files: readonly string[], phase: string): string =>
  `Edits that were copied before are now neither in this folder nor in a commit of it: ${firstOf(files)}. Their copy stays on origin. \`edits discard ${phase}\` deletes it if they were given up on purpose, \`edits restore ${phase}\` brings them back.`;

export const keyWords = ({ why, kind }: Pick<LeftOut, "why" | "kind">): string => kind === undefined ? why : `holds what looks like ${kind}`;

// A commit that nothing sends by itself, and what is left to do about it.
export interface Held { what: string; wayOut: string }

export const LFS_WAY_OUT = "Run spec.ts push, which brings the file as well";
export const WAY_OUT = "Take it out of the commit. Only a person decides that it may leave: spec.ts push --cleared <commit>";

export const leftOutNames = (leftOut: readonly LeftOut[]): string => firstOf(leftOut.map((each) => `${each.path} (${keyWords(each)})`));

// Whether the last copy of a folder has to stay beside what comes next. Once the folder is clean every file of it must be
// somewhere. While work goes on there, dropping some of it is part of the work, and only losing all of it is not.
// `isSameFolder`: the one it was made in.
export function mustStay({ files, lost }: { files: readonly string[]; lost: readonly string[] }, { isSameFolder, isClean }: { isSameFolder: boolean; isClean: boolean }): boolean {
  return lost.length > 0 && (!isSameFolder || isClean || lost.length === files.length);
}
