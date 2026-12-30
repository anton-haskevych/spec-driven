import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner, type Runner } from "../core/run";
import { chatSize } from "../runtime/codex/chat-log";
import { isPersonsPrompt } from "../runtime/codex/prompt-sender";
import { crewId } from "../runtime/identity";
import { LOCAL_CODEX } from "../runtime/sessions";
import { fileTail } from "../sessions/usage";
import { LONG_TURN_MS, noteTurnEnd } from "../sync/turn-ended";
import { moveLine, sessionBudgetMemory } from "./context-budget";
import { contextOutput } from "./context-output";
import { momentOf, newsAtHook, printAndMark } from "./hub-news";
import { CODEX_WORDS, crewsHere } from "./overseer-lines";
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

function newsFor(input: HookInput) {
  const { session_id: id, hook_event_name: event, cwd } = input;
  return typeof id === "string" && typeof event === "string" && TELLING.has(event) ? newsAtHook(crewId({ source: LOCAL_CODEX, id }), { ...momentOf(input), cwd: typeof cwd === "string" && isAbsolute(cwd) ? cwd : undefined }) : undefined;
}

// What a chat that runs a crew, or ran one, has to hear. Every step of every thread asks, so the rest is loaded only for those.
async function crewLine({ session_id: id, hook_event_name: event, prompt, ...payload }: HookInput): Promise<string | undefined> {
  if (typeof id !== "string" || (event !== "PostToolUse" && event !== "UserPromptSubmit")) return undefined;
  const session = crewId({ source: LOCAL_CODEX, id }), crews = crewsHere(session);
  if (crews?.directs.length) return moveLine({ ...payload, session_id: session }, crews.directs, (each) => sessionBudgetMemory(each), (transcript) => chatSize(fileTail(transcript)), CODEX_WORDS);
  return event === "UserPromptSubmit" && crews?.left.length && isPersonsPrompt(prompt) ? (await import("./old-chat")).personTyped(crews.left, { tool: "send_message_to_thread" }) : undefined;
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
    const asks = own === undefined && isRecord(input) && input.agent_id == null ? input : undefined;
    // Neither may keep the other one back.
    const crew = asks && await crewLine(asks).catch(() => undefined);
    const telling = asks && await newsFor(asks)?.catch(() => undefined);
    await printAndMark(own ?? contextOutput(String(isRecord(input) && input.hook_event_name), [crew, telling?.text]), telling);
    process.exit(0);
  } catch {
    console.error("Spec hook unavailable. Run the explicit checks.");
  }
}
