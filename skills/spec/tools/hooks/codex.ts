import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { readTextIfExists } from "../core/files";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner, type Runner } from "../core/run";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { isSpecDocPath } from "../core/spec-folders";
import { formatIssues } from "../doctor/issue";
import { planShapeOf } from "../plan/plan-diff";
import { noticePlanChange, sessionPlanMemory } from "../plan/plan-version";
import { readLocalPlans } from "../plan/read-plans";
import { inspectCandidate } from "../runtime/codex/candidate";
import { fileTail } from "../sessions/usage";
import { patchPaths, projectPath, type PatchPaths } from "./codex-patch";
import { endScope, ensurePrivateDir, EXPLICIT_CHECKS, hookDir, readScope, type HookScope } from "./codex-scope";
import { budgetResponse, sessionBudgetMemory } from "./context-budget";
import { recallForPaths, sessionMemory } from "./lesson-recall";
import { createFileChecker } from "../doctor/file-check";
import { readSpecWrites, recordSpecWrite } from "./spec-writes";
import { spokenMemory, stopRunner, unsavedWorkNotice, UNSAVED_TAG, type TreeCheck } from "./unsaved-work";

interface CodexHookDeps {
  root: string;
  runner: Runner;
  stateDir?: string;
}

type HookInput = Record<string, unknown>;
type Event = "PreToolUse" | "PostToolUse";

export function codexHookResponse(input: unknown, deps: CodexHookDeps): string | undefined {
  if (!isRecord(input)) return undefined;
  const { session_id: id, hook_event_name: event, cwd } = input;
  if (typeof id !== "string" || !id.trim() || id.trim() !== id || typeof cwd !== "string" || !isAbsolute(cwd)) return undefined;
  const dir = hookDir(id, deps.stateDir);
  if (!existsSync(dir) && !(event === "PostToolUse" && input.tool_name === "apply_patch")) return undefined;
  if (event === "SessionEnd" || event === "Stop") {
    if (input.agent_id != null) return undefined;
    ensurePrivateDir(dir);
    if (event === "SessionEnd") {
      if (input.reason === "other") endScope(dir, deps.root, cwd);
      return undefined;
    }
    const reason = stopFeedback(input, dir, deps.runner);
    if (!reason) return undefined;
    return JSON.stringify(readScope(dir, deps.root, cwd) ? { decision: "block", reason } : { systemMessage: reason });
  }
  if (event !== "PreToolUse" && event !== "PostToolUse") return undefined;
  try {
    return toolFeedback(event, input, cwd, dir, deps);
  } catch {
    return context(event, [`Spec edit checks could not complete. ${EXPLICIT_CHECKS}`]);
  }
}

function toolFeedback(event: Event, input: HookInput, cwd: string, dir: string, deps: CodexHookDeps): string | undefined {
  if (existsSync(dir)) ensurePrivateDir(dir);
  const scope = readScope(dir, deps.root, cwd);
  const patch = input.tool_name === "apply_patch";
  if (!scope && (!patch || event !== "PostToolUse")) return undefined;
  const paths = patch ? patchPaths(input.tool_input, cwd) : undefined;
  if (event === "PostToolUse" && paths) recordEdits(paths, cwd, dir);
  if (!scope) return undefined;
  if (patch && !paths) return context(event, [`Cannot identify edited paths. ${EXPLICIT_CHECKS}`]);
  if (!patch && typeof input.transcript_path !== "string") return undefined;
  const assets = inspectCandidate(deps.root);
  if (!assets.ok || assets.value.revision !== scope.revision) {
    return context(event, ["Spec plugin changed. Start a fresh session before continuing."]);
  }
  if (duplicate(event, input.tool_use_id, dir)) return undefined;
  if (event === "PreToolUse") return paths ? beforeEdit(paths, scope, dir, deps.runner) : undefined;
  return context(event, [paths && validation(paths, scope, deps.runner), budget(input, dir)]);
}

function recordEdits(paths: PatchPaths, cwd: string, dir: string): void {
  for (const file of [...paths.changed, ...paths.removed]) {
    if (!file.includes("/docs/specs/")) continue;
    ensurePrivateDir(dir);
    recordSpecWrite({ session_id: "local", cwd, tool_name: "Edit", tool_input: { file_path: file } }, dir);
  }
}

function duplicate(event: Event, call: unknown, dir: string): boolean {
  if (typeof call !== "string" || !call) return false;
  const file = sessionStateFile("events", "local", { dir });
  const keys = parseJson(readTextIfExists(file) ?? "");
  const seen = Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : [];
  const key = `${event}:${call}`;
  if (seen.includes(key)) return true;
  writeAtomically(file, JSON.stringify([...seen.slice(-63), key]));
  return false;
}

function beforeEdit(paths: PatchPaths, scope: HookScope, dir: string, runner: Runner): string | undefined {
  const all = [...paths.changed, ...paths.removed];
  const project = all.flatMap((path) => projectPath(scope.cwd, path) ?? []);
  const lesson = recallForPaths(scope.cwd, project, sessionMemory("local", dir));
  const plan = sessionPlanMemory("local", dir);
  const joined = plan.shown(scope.spec) && readLocalPlans(scope.cwd, { runner }, new Date()).joined(scope.spec);
  const change = joined ? noticePlanChange(plan, scope.spec, planShapeOf(joined)) : undefined;
  const skipped = all.length !== project.length ? "Some patch paths are outside this checkout or linked. Check them separately." : undefined;
  return context("PreToolUse", [change, skipped, lesson]);
}

function validation(paths: PatchPaths, scope: HookScope, runner: Runner): string | undefined {
  const checkFile = createFileChecker(scope.cwd, runner, true);
  const errors = paths.changed.flatMap((file) => {
    const path = projectPath(scope.cwd, file);
    if (!path || !isSpecDocPath(path)) return [];
    return checkFile(file).filter((issue) => issue.severity === "error");
  });
  const removed = paths.removed.some((file) => isSpecDocPath(relative(scope.cwd, file)));
  if (!errors.length && !removed) return undefined;
  const check = removed ? "A spec file was deleted or moved. Check references and run the full spec doctor." : "";
  return [errors.length && "Spec doctor found problems after this edit. Correct them before moving on.", formatIssues(errors, scope.cwd), check].filter(Boolean).join("\n");
}

function context(event: Event, lines: (string | undefined)[]): string | undefined {
  const additionalContext = lines.filter(Boolean).join("\n").slice(0, 6_000);
  return additionalContext ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } }) : undefined;
}

function budget(input: HookInput, dir: string): string | undefined {
  if (input.agent_id != null || typeof input.transcript_path !== "string") return undefined;
  try {
    const tokens = lastCodexTokens(fileTail(input.transcript_path)(256 * 1024).text);
    const memory = sessionBudgetMemory("local", dir);
    const result = budgetResponse(tokens, memory.read());
    if (result.next) memory.write(result.next);
    return result.output;
  } catch {
    return undefined;
  }
}

export function lastCodexTokens(text: string): number | undefined {
  for (const line of text.split("\n").reverse()) {
    if (!line.includes('"token_count"')) continue;
    const row = parseJson(line);
    if (!isRecord(row) || row.type !== "event_msg" || !isRecord(row.payload) || row.payload.type !== "token_count") continue;
    const info = row.payload.info;
    const usage = isRecord(info) && info.last_token_usage;
    const input = isRecord(usage) && usage.input_tokens;
    if (typeof input === "number" && Number.isSafeInteger(input) && input > 0) return input;
  }
  return undefined;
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
    const root = realpathSync(join(import.meta.dir, "../../../.."));
    const runner: Runner = { run: (argv, options) => systemRunner.run(argv, { timeoutMs: 1200, ...options }) };
    const result = codexHookResponse(parseJson(await Bun.stdin.text()), { root, runner });
    if (result) console.log(result);
  } catch {
    console.error("Spec hook unavailable. Run the explicit checks.");
  }
}
