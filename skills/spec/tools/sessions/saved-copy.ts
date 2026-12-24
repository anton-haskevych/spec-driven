import { digest } from "../core/digest";
import { isRecord, stringField } from "../core/frontmatter";
import { parseJson } from "../core/json";

// What a copy of somebody's unsaved work says about itself. It stands in the message of its commit, and its tree is the
// folder as it was.

export interface Place { spec: string; phase: string }

export interface Folder { person: string; host: string; cwd: string }

export type During = "merge" | "rebase" | "cherry-pick" | "revert";
export interface LeftOut { path: string; why: string }

export interface SavedCopy extends Folder {
  session: string;
  branch?: string;
  // When the turn ended. A laptop that wakes up sends late, and that is no sign that somebody works.
  at: string;
  files: number;
  // Those before it that no branch of the remote has.
  commits: number;
  leftOut: LeftOut[];
  during?: During;
}

// The one that a folder sent last.
export interface Copy { sha: string; tree: string; parents: string; leftOut: readonly LeftOut[] }

export const SAVED_REFS = "refs/spec-saved";
export const savedRefsOf = (spec: string, phase: string): string => `${SAVED_REFS}/${spec}/${phase}/`;

// One for each folder. Two computers can have the same name, and a name may have no letter that fits here.
export function savedRef({ spec, phase }: Place, { person, host, cwd }: Folder): string {
  const name = `${person} ${host}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${savedRefsOf(spec, phase)}${name ? `${name}-` : ""}${digest([person, host, cwd].join("\n")).slice(0, 8)}`;
}

// A long list is cut: it is read by people, and a commit's message is no place for ten thousand names.
const MOST_NAMES = 50;

export function savedMessage({ spec, phase }: Place, copy: SavedCopy): string {
  return `Unsaved edits of ${spec} phase ${phase}\n\n${JSON.stringify({ ...copy, leftOut: copy.leftOut.slice(0, MOST_NAMES) })}\n`;
}

const DURING: readonly During[] = ["merge", "rebase", "cherry-pick", "revert"];

// Somebody else wrote it, and an agent reads it. So each field is taken by itself and stays on one line.
export function readSavedCopy(message: string): SavedCopy | undefined {
  const data = parseJson(message.slice(message.indexOf("\n\n") + 2));
  if (!isRecord(data)) return undefined;
  const [person, host, cwd, session, at, branch, during] = ["person", "host", "cwd", "session", "at", "branch", "during"].map((name) => stringField(data, name));
  if (!person || !host || !cwd || !session || !at || !Number.isFinite(Date.parse(at))) return undefined;
  const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
  const leftOut = (Array.isArray(data.leftOut) ? data.leftOut : []).slice(0, MOST_NAMES).flatMap((each) => {
    const path = isRecord(each) && stringField(each, "path"), why = isRecord(each) && stringField(each, "why");
    return path && why ? [{ path: oneLine(path), why: oneLine(why) }] : [];
  });
  return { person: oneLine(person), host: oneLine(host), cwd, session, at, files: count(data.files), commits: count(data.commits), leftOut,
    ...(branch && { branch: oneLine(branch) }), ...(DURING.includes(during as During) && { during: during as During }) };
}

const oneLine = (text: string): string => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").slice(0, 200);
