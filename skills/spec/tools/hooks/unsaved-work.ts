import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt, type Git } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner, type Runner } from "../core/run";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { locateSpecFile } from "../core/spec-folders";
import { unsavedPaths } from "../workspaces/changes";
import { readSpecWrites, type SpecWrite } from "./spec-writes";

export const UNSAVED_TAG = "spec-driven unsaved:";

export interface TreeCheck {
  dir: string;
  unsaved: Result<string[]>;
}

export interface StopFacts {
  stopHookActive: boolean;
  trees: readonly TreeCheck[];
}

export interface SpokenState {
  key?: string;
}

export interface SpokenMemory {
  read(): SpokenState;
  write(state: SpokenState): void;
}

export interface StopDeps {
  written(sessionId: string): SpecWrite[];
  gitFor(root: string): Git;
  exists(path: string): boolean;
  memoryFor(sessionId: string): SpokenMemory;
  specTool: string;
  describe?: (trees: readonly TreeCheck[]) => string;
}

export interface UnsavedResponse {
  output?: string;
  next?: SpokenState;
}

// No age gate: a session's last reply is exactly when this must speak. It speaks once per set of unsaved paths;
// a failed check is its own key, so a broken git blocks once, never every reply.
export function unsavedResponse(facts: StopFacts, state: SpokenState, specTool: string, describe?: StopDeps["describe"]): UnsavedResponse {
  if (facts.stopHookActive) return {};
  const key = spokenKey(facts.trees);
  if (key === "") return state.key === undefined ? {} : { next: {} };
  if (key === state.key) return {};
  return { output: describe ? describe(facts.trees) : message(facts.trees, specTool), next: { key } };
}

// Runs after every reply in every session: nothing recorded (or a Stop already being answered) asks no git.
export function unsavedWorkResponse(payload: unknown, deps: StopDeps): string | undefined {
  const reason = unsavedWorkNotice(payload, deps);
  return reason ? JSON.stringify({ decision: "block", reason }) : undefined;
}

export function unsavedWorkNotice(payload: unknown, deps: StopDeps): string | undefined {
  if (!isRecord(payload) || typeof payload.session_id !== "string" || payload.stop_hook_active === true) return undefined;
  const written = deps.written(payload.session_id);
  if (written.length === 0) return undefined;

  const memory = deps.memoryFor(payload.session_id);
  const facts: StopFacts = { stopHookActive: false, trees: checkTrees(written, deps) };
  const { output, next } = unsavedResponse(facts, memory.read(), deps.specTool, deps.describe);
  if (next) memory.write(next);
  return output;
}

// A root whose .git is gone (a removed lane tree) took its files with it: nothing left to save there.
function checkTrees(written: readonly SpecWrite[], deps: StopDeps): TreeCheck[] {
  const byRoot = new Map<string, string[]>();
  for (const { root, path } of written) byRoot.set(root, [...(byRoot.get(root) ?? []), path]);
  return [...byRoot]
    .filter(([root]) => deps.exists(join(root, ".git")))
    .map(([root, paths]) => ({ dir: root, unsaved: unsavedPaths(deps.gitFor(root), paths.sort()) }));
}

export function spokenMemory(sessionId: string, dir = tmpdir()): SpokenMemory {
  const file = sessionStateFile("unsaved-spoken", sessionId, { dir });
  return { read: () => readSpoken(file), write: (state) => writeAtomically(file, JSON.stringify(state)) };
}

function readSpoken(file: string): SpokenState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(parsed) && typeof parsed.key === "string" ? { key: parsed.key } : {};
  } catch {
    return {};
  }
}

function spokenKey(trees: readonly TreeCheck[]): string {
  const keys = trees.flatMap(({ dir, unsaved }) => (unsaved.ok ? unsaved.value.map((path) => join(dir, path)) : [`?${dir}`]));
  return [...new Set(keys)].sort().join("\n");
}

function message(trees: readonly TreeCheck[], specTool: string): string {
  const dirty = trees.flatMap(({ dir, unsaved }) => (unsaved.ok && unsaved.value.length > 0 ? [{ dir, paths: [...unsaved.value].sort() }] : []));
  const unread = trees.flatMap(({ dir, unsaved }) => (unsaved.ok ? [] : [`${UNSAVED_TAG} couldn't check the spec docs you wrote in ${dir} (${unsaved.reason}). Check git status and git log --not --remotes there yourself; commit and send any that aren't on a remote.`]));
  const lines = dirty.length > 0 ? [unsavedLine(dirty, specTool), ...unread] : unread;
  return [...lines, "If you're waiting on the user's answer, say so in one line and stop."].join("\n");
}

function unsavedLine(dirty: ReadonlyArray<{ dir: string; paths: string[] }>, specTool: string): string {
  const count = dirty.reduce((sum, { paths }) => sum + paths.length, 0);
  const where = dirty.map(({ dir, paths }) => `in ${dir}: ${paths.join(", ")}`).join("; ");
  const commits = dirty.map(({ dir, paths }) => commitCommand(dir, paths)).join(", ");
  const specs = [...new Set(dirty.flatMap(({ dir, paths }) => paths.flatMap((path) => locateSpecFile(join(dir, path))?.spec.name ?? [])))].sort();
  const close = specs.length > 0 ? `, then end with the last line of ${specs.map((spec) => `bun ${shellWord(specTool)} close-check ${spec}`).join(" and ")}` : "";
  const docs = count === 1 ? "1 spec doc that isn't" : `${count} spec docs that aren't`;
  return `${UNSAVED_TAG} you wrote ${docs} on a remote yet (${where}). Commit them (${commits}) and send them with bun ${shellWord(specTool)} push from that tree (it names the command to use instead when the branch needs another)${close}.`;
}

// `add` first: `git commit -- <path>` refuses a file git doesn't track yet.
function commitCommand(dir: string, paths: readonly string[]): string {
  const git = `git -C ${shellWord(dir)}`;
  const pathspec = paths.map(shellWord).join(" ");
  return `${git} add -- ${pathspec} && ${git} commit -m "<why>" -- ${pathspec}`;
}

function shellWord(word: string): string {
  return /^[\w./@:+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

// The hook has 5 s in all and runs up to three git calls per tree: a slow repo reads as "couldn't check".
const GIT_TIMEOUT_MS = 1200;
const timedRunner: Runner = { run: (argv, options = {}) => systemRunner.run(argv, { timeoutMs: GIT_TIMEOUT_MS, ...options }) };

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const response = unsavedWorkResponse(raw.trim() ? JSON.parse(raw) : undefined, {
      written: (sessionId) => readSpecWrites(sessionId),
      gitFor: (root) => gitAt(root, timedRunner),
      exists: existsSync,
      memoryFor: (sessionId) => spokenMemory(sessionId),
      specTool: resolve(import.meta.dir, "..", "spec.ts"),
    });
    if (response) console.log(response);
  } catch (error) {
    // Fail open: a reminder never keeps a session from stopping. stderr on exit 0 reaches the hook log, not Claude.
    console.error(`${UNSAVED_TAG} ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(0);
}
