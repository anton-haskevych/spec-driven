import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner, type Runner } from "../core/run";
import { crewId } from "../runtime/identity";
import { LOCAL_CODEX } from "../runtime/sessions";
import { LONG_TURN_MS, noteTurnEnd } from "../sync/turn-ended";
import { contextOutput } from "./context-output";
import { newsAtHook, printAndMark } from "./hub-news";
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
  if (event === "PostToolUse") return input.tool_name === "apply_patch" ? contextOutput(event, [recordPatch(input.tool_input, cwd, dir)]) : undefined;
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
    return "Could not record this spec edit. Check for unsaved spec files before you finish.";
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

// With each step, each prompt and when the thread is opened again.
const TELLING = new Set(["PostToolUse", "UserPromptSubmit", "SessionStart"]);

function newsFor({ session_id: id, hook_event_name: event }: HookInput) {
  return typeof id === "string" && typeof event === "string" && TELLING.has(event) ? newsAtHook(crewId({ source: LOCAL_CODEX, id }), { isReopened: event === "SessionStart", isPrompt: event === "UserPromptSubmit" }) : undefined;
}

// Before anything can end the hook. A turn can last for hours, so its steps count as well.
function noteTurn(input: unknown): void {
  if (!isRecord(input) || input.agent_id != null || typeof input.session_id !== "string" || !["Stop", "PostToolUse"].includes(String(input.hook_event_name))) return;
  try {
    noteTurnEnd(crewId({ source: LOCAL_CODEX, id: input.session_id }), input.hook_event_name === "Stop" ? {} : { every: LONG_TURN_MS });
  } catch {
    // The next turn asks again.
  }
}

if (import.meta.main) {
  try {
    const runner: Runner = { run: (argv, options) => systemRunner.run(argv, { timeoutMs: 1200, ...options }) };
    const input = parseJson(await Bun.stdin.text());
    noteTurn(input);
    const own = codexHookResponse(input, { runner });
    const telling = own === undefined && isRecord(input) && input.agent_id == null ? await newsFor(input) : undefined;
    await printAndMark(own ?? contextOutput(String(isRecord(input) && input.hook_event_name), [telling?.text]), telling);
    process.exit(0);
  } catch {
    console.error("Spec hook unavailable. Run the explicit checks.");
  }
}
