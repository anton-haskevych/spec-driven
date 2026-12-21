import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { committedDocuments } from "../commands/managed-pickup";
import { markdownFilesIn } from "../core/files";
import type { Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import type { Runner } from "../core/run";
import { sessionStateFile } from "../core/session-state";
import { gitRoot, isSpecDocPath, type SpecFolder } from "../core/spec-folders";
import type { PhaseState } from "../core/spec-state";
import { formatIssues } from "../doctor/issue";
import { PROJECT_LEDGER_DIR } from "../lessons/project-ledger";
import { patchPaths, projectPath } from "./codex-patch";
import { ensurePrivateDir, EXPLICIT_CHECKS } from "./codex-scope";
import { recallForPaths, sessionMemory } from "./lesson-recall";
import { createFileChecker } from "../doctor/file-check";

interface Context {
  cwd: string;
  folder: SpecFolder;
  phase: Pick<PhaseState, "id" | "pointer">;
  git: Git;
  runner: Runner;
  head: string;
  binding: string;
}

function recall(context: Context, paths: string[], scratch: string) {
  const { cwd, git, head, binding } = context;
  if (!paths.length) return;
  const ledger = join(cwd, PROJECT_LEDGER_DIR);
  if (!projectPath(cwd, ledger)) return EXPLICIT_CHECKS;
  const files = markdownFilesIn(ledger).filter(name => name !== "INDEX.md").map(name => join(PROJECT_LEDGER_DIR, name));
  if (!files.length) return;
  const docs = committedDocuments(git, cwd, head, files);
  if (!docs || !/^[a-f0-9]{64}$/.test(binding)) return EXPLICIT_CHECKS;
  const dir = join(realpathSync(scratch), "spec-driven-feedback-" + binding);
  if (dir.startsWith(cwd + sep)) return EXPLICIT_CHECKS;
  ensurePrivateDir(dir);
  const file = sessionStateFile("recall", "local", { dir, ext: "txt" });
  const prior = lstatSync(file, { throwIfNoEntry: false });
  if (prior && (!prior.isFile() || prior.nlink !== 1 || (process.getuid && prior.uid !== process.getuid()))) return EXPLICIT_CHECKS;
  const memory = sessionMemory("local", dir);
  const names: string[] = [];
  const lesson = recallForPaths(cwd, paths, { seen: memory.seen, remember: added => names.push(...added) });
  if (!lesson) return;
  if (names.some(name => !docs.has(join(PROJECT_LEDGER_DIR, name)))
    || !isDeepStrictEqual(docs, committedDocuments(git, cwd, head, files))) return EXPLICIT_CHECKS;
  memory.remember(names);
  return lesson;
}

function validation(context: Context, changed: string[], removed: string[]) {
  const { cwd, runner } = context;
  const checkFile = createFileChecker(cwd, runner, true);
  const errors = changed.flatMap(file => {
    if (!isSpecDocPath(relative(cwd, file))) return [];
    if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw Error("unverified edit");
    return checkFile(file).filter(issue => issue.severity === "error");
  });
  const moved = removed.some(file => isSpecDocPath(relative(cwd, file)));
  return [errors.length && "Spec doctor found problems after this edit. Correct them before moving on.", formatIssues(errors, cwd),
    moved && "A spec file was deleted or moved. Check references and run the full spec doctor."].filter(Boolean).join("\n");
}

export function renderFeedback(hook: Record<string, unknown>, context: Context, scratch = tmpdir()) {
  const { hook_event_name: event, tool_input } = hook;
  if (event !== "PreToolUse" && event !== "PostToolUse") return;
  const output = (text?: string) => text ? JSON.stringify({
    hookSpecificOutput: { hookEventName: event, additionalContext: text.slice(0, 6_000) },
  }) : undefined;
  const { cwd, folder } = context;
  try {
    const paths = patchPaths(tool_input, cwd);
    if (!paths) return output(EXPLICIT_CHECKS);
    const code: string[] = [];
    for (const file of [...paths.changed, ...paths.removed]) {
      const path = projectPath(cwd, file);
      if (!path || path.split(sep).includes(".git") || gitRoot(dirname(file)) !== cwd) return;
      if (!isSpecDocPath(path)) { code.push(path); continue; }
      if (!file.startsWith(folder.dir + sep)) return;
      const local = relative(folder.dir, file);
      if ((local.startsWith("phases/") && local !== context.phase.pointer)
        || (local.startsWith("in-flight/") && local !== phaseInFlightFile(context.phase.id))) return;
    }
    return output(event === "PreToolUse" ? recall(context, code, scratch) : validation(context, paths.changed, paths.removed));
  } catch { return output(EXPLICIT_CHECKS); }
}
