import { join } from "node:path";
import type { Result } from "../core/result";
import { locateSpecFile } from "../core/spec-folders";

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

export interface UnsavedResponse {
  output?: string;
  next?: SpokenState;
}

// No age gate: a session's last reply is exactly when this must speak. It speaks once per set of unsaved paths;
// a failed check is its own key, so a broken git blocks once, never every reply.
export function unsavedResponse(facts: StopFacts, state: SpokenState, specTool: string): UnsavedResponse {
  if (facts.stopHookActive) return {};
  const key = spokenKey(facts.trees);
  if (key === "") return state.key === undefined ? {} : { next: {} };
  if (key === state.key) return {};
  return { output: message(facts.trees, specTool), next: { key } };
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
  const commits = dirty.map(({ dir, paths }) => `git -C ${shellWord(dir)} commit -- ${paths.map(shellWord).join(" ")}`).join(", ");
  const specs = [...new Set(dirty.flatMap(({ dir, paths }) => paths.flatMap((path) => locateSpecFile(join(dir, path))?.spec.name ?? [])))].sort();
  const close = specs.length > 0 ? `, then end with the last line of ${specs.map((spec) => `bun ${shellWord(specTool)} close-check ${spec}`).join(" and ")}` : "";
  return `${UNSAVED_TAG} you wrote ${count} spec ${count === 1 ? "doc" : "docs"} that aren't on a remote yet (${where}). Commit them (${commits}) and send them with bun ${shellWord(specTool)} push from that tree (it names the command to use instead when the branch needs another)${close}.`;
}

function shellWord(word: string): string {
  return /^[\w./@:+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}
