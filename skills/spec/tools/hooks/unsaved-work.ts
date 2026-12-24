import { parseJson } from "../core/json";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt, type Git } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner, type Runner } from "../core/run";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { noteTurnEnd } from "../sync/turn-ended";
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
  describe?: (trees: readonly TreeCheck[]) => string;
}

export interface UnsavedResponse {
  output?: string;
  next?: SpokenState;
}

// Claude stops after progress replies too. Keep one warning per unresolved
// checkout, even if the file list changes or Git temporarily cannot read it.
// Codex supplies a separate, path-specific notice with its own permissions.
export function unsavedResponse(facts: StopFacts, state: SpokenState, describe?: StopDeps["describe"]): UnsavedResponse {
  if (facts.stopHookActive) return {};
  const unresolved = facts.trees.filter(t => !t.unsaved.ok || t.unsaved.value.length);
  if (!unresolved.length) return state.key === undefined ? {} : { next: {} };
  if (describe) {
    const key = spokenKey(unresolved);
    return key === state.key ? {} : { output: describe(unresolved), next: { key } };
  }
  const key = JSON.stringify(unresolved.map(t => t.dir).sort());
  if (state.key === key) return {};
  const prior = state.key ? parseJson(state.key) : undefined;
  const fresh = unresolved.filter(t => !Array.isArray(prior) || !prior.includes(t.dir));
  return fresh.length ? { output: message(fresh), next: { key } } : { next: { key } };
}

export function unsavedWorkResponse(payload: unknown, deps: StopDeps): string | undefined {
  if (isRecord(payload) && Array.isArray(payload.background_tasks)
    && payload.background_tasks.some(task => isRecord(task) && task.status === "running"
      && (task.type === "shell" || task.type === "subagent" || task.type === "workflow"))) return;
  const reason = unsavedWorkNotice(payload, deps);
  return reason ? JSON.stringify({ decision: "block", reason }) : undefined;
}

export function unsavedWorkNotice(payload: unknown, deps: StopDeps): string | undefined {
  if (!isRecord(payload) || typeof payload.session_id !== "string" || payload.stop_hook_active === true) return undefined;
  const written = deps.written(payload.session_id);
  if (written.length === 0) return undefined;

  const memory = deps.memoryFor(payload.session_id);
  const facts: StopFacts = { stopHookActive: false, trees: checkTrees(written, deps) };
  const { output, next } = unsavedResponse(facts, memory.read(), deps.describe);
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

function message(trees: readonly TreeCheck[]): string {
  const paths = trees.flatMap(({ dir, unsaved }) => unsaved.ok ? unsaved.value.map(path => join(dir, path)) : []);
  const errors = trees.flatMap(({ dir, unsaved }) => unsaved.ok ? [] : [`Could not check ${dir} (${unsaved.reason}).`]);
  const remaining = paths.length > 3 ? " and " + (paths.length - 3) + " more" : "";
  const files = paths.length ? ["Still local: " + paths.slice(0, 3).join(", ") + remaining + "."] : [];
  return [UNSAVED_TAG, ...files, ...errors, "Verify publication with close-check before closing. Respect any hold or pending decision."].join(" ");
}

// Leave room for startup and the hook response in the host's five seconds.
export function stopRunner(runner: Runner): Runner {
  const until = performance.now() + 3500;
  return { run(argv, options) {
    const remaining = Math.floor(until - performance.now());
    if (remaining <= 0) return { code: 124, stdout: "", stderr: "Stop check time limit reached" };
    return runner.run(argv, { ...options, timeoutMs: Math.min(remaining, 1200) });
  } };
}

// Before anything can end the hook: what is only in this folder leaves now, whether or not there is something to say.
function noteTurn(raw: string): void {
  try {
    const payload = parseJson(raw);
    if (isRecord(payload) && typeof payload.session_id === "string") noteTurnEnd(payload.session_id);
  } catch {
    // The next turn asks again.
  }
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    noteTurn(raw);
    const timedRunner = stopRunner(systemRunner);
    const response = unsavedWorkResponse(raw.trim() ? JSON.parse(raw) : undefined, {
      written: (sessionId) => readSpecWrites(sessionId),
      gitFor: (root) => gitAt(root, timedRunner),
      exists: existsSync,
      memoryFor: (sessionId) => spokenMemory(sessionId),
    });
    if (response) console.log(response);
  } catch (error) {
    // Fail open: a reminder never keeps a session from stopping. stderr on exit 0 reaches the hook log, not Claude.
    console.error(`${UNSAVED_TAG} ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(0);
}
