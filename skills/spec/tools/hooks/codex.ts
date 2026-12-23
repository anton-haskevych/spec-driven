import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner, type Runner } from "../core/run";
import { patchPaths, type PatchPaths } from "./codex-patch";
import { clearHookState, ensurePrivateDir, hookDir } from "./codex-state";
import { readSpecWrites, recordSpecWrite } from "./spec-writes";
import { spokenMemory, stopRunner, unsavedWorkNotice, UNSAVED_TAG, type TreeCheck } from "./unsaved-work";

interface CodexHookDeps {
  runner: Runner;
  stateDir?: string;
}

type HookInput = Record<string, unknown>;

export function codexHookResponse(input: unknown, deps: CodexHookDeps): string | undefined {
  if (!isRecord(input)) return undefined;
  const { session_id: id, hook_event_name: event, cwd } = input;
  if (typeof id !== "string" || !id.trim() || id.trim() !== id || typeof cwd !== "string" || !isAbsolute(cwd)) return undefined;
  const dir = hookDir(id, deps.stateDir);
  if (event === "PostToolUse") return input.tool_name === "apply_patch" ? recordPatch(input.tool_input, cwd, dir) : undefined;
  if (!existsSync(dir) || input.agent_id != null) return undefined;
  if (event === "SessionEnd" && input.reason === "other") clearHookState(dir);
  if (event !== "Stop") return undefined;
  ensurePrivateDir(dir);
  const systemMessage = stopFeedback(input, dir, deps.runner);
  return systemMessage ? JSON.stringify({ systemMessage }) : undefined;
}

function recordPatch(patch: unknown, cwd: string, dir: string): string | undefined {
  const paths = patchPaths(patch, cwd);
  if (!paths) return undefined;
  try {
    recordEdits(paths, cwd, dir);
    return undefined;
  } catch {
    const additionalContext = "Could not record this spec edit. Check for unsaved spec files before you finish.";
    return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
  }
}

function recordEdits(paths: PatchPaths, cwd: string, dir: string): void {
  for (const file of [...paths.changed, ...paths.removed]) {
    if (!file.includes("/docs/specs/")) continue;
    ensurePrivateDir(dir);
    recordSpecWrite({ session_id: "local", cwd, tool_name: "Edit", tool_input: { file_path: file } }, dir);
  }
}

function stopFeedback(input: HookInput, dir: string, runner: Runner): string | undefined {
  const bounded = stopRunner(runner);
  return unsavedWorkNotice({ ...input, session_id: "local" }, {
    written: (id) => readSpecWrites(id, dir),
    gitFor: (root) => gitAt(root, bounded),
    exists: existsSync,
    memoryFor: (id) => spokenMemory(id, dir),
    describe: unsavedNotice,
  });
}

function unsavedNotice(trees: readonly TreeCheck[]): string {
  const files = trees.flatMap(({ dir, unsaved }) => unsaved.ok ? unsaved.value.map((path) => join(dir, path)) : [`could not check ${dir}`]);
  return `${UNSAVED_TAG} ${files.join(", ")}. Report the local state. Do not publish or commit without authorization.`;
}

if (import.meta.main) {
  try {
    const runner: Runner = { run: (argv, options) => systemRunner.run(argv, { timeoutMs: 1200, ...options }) };
    const result = codexHookResponse(parseJson(await Bun.stdin.text()), { runner });
    if (result) console.log(result);
  } catch {
    console.error("Spec hook unavailable. Run the explicit checks.");
  }
}
