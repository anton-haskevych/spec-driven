import { appendFileSync, readFileSync } from "node:fs";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile } from "../core/session-state";
import { findProjectDir } from "../core/spec-folders";
import { loadProjectLessons } from "../lessons/project-ledger";
import { describeLesson, lessonsForFiles, toProjectPath } from "../lessons/recall";

export interface RecallMemory {
  seen(name: string): boolean;
  remember(names: readonly string[]): void;
}

const WATCHED_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);
const MAX_PER_EDIT = 3;
const SPEC_FILES = /(^|\/)docs\/specs\//;

export function recallResponse(payload: unknown, fallbackDir: string, memory: RecallMemory): string | undefined {
  if (!isRecord(payload) || !WATCHED_TOOLS.has(String(payload.tool_name))) return undefined;
  const input = payload.tool_input;
  const rawPath = isRecord(input) ? input.file_path : undefined;
  if (typeof rawPath !== "string") return undefined;

  const projectDir = findProjectDir(typeof payload.cwd === "string" ? payload.cwd : fallbackDir);
  const path = toProjectPath(rawPath, projectDir);
  const additionalContext = recallForPaths(projectDir, [path], memory);
  return additionalContext ? JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } }) : undefined;
}

export function recallForPaths(projectDir: string, paths: readonly string[], memory: RecallMemory): string | undefined {
  const code = paths.filter((path) => !SPEC_FILES.test(path) && !path.startsWith(".."));
  if (code.length === 0) return undefined;
  const fresh = lessonsForFiles(loadProjectLessons(projectDir), code)
    .filter((lesson) => !memory.seen(lesson.name))
    .slice(0, MAX_PER_EDIT);
  if (fresh.length === 0) return undefined;
  memory.remember(fresh.map((lesson) => lesson.name));

  const target = code.length === 1 ? code[0] : `${code.length} edited paths`;
  return `Project lessons for ${target} (docs/specs/_ledger; each shown once per session):\n${fresh.map(describeLesson).join("\n")}`;
}

export function sessionMemory(sessionId: string, dir?: string): RecallMemory {
  const file = sessionStateFile("recall", sessionId, { ext: "txt", dir });
  const shown = new Set(readLines(file));
  return {
    seen: (name) => shown.has(name),
    remember: (names) => appendFileSync(file, names.map((name) => `${name}\n`).join("")),
  };
}

function readLines(file: string): string[] {
  try {
    return readFileSync(file, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const payload: unknown = raw.trim() ? JSON.parse(raw) : undefined;
    const sessionId = isRecord(payload) && typeof payload.session_id === "string" ? payload.session_id : "unknown";
    const response = recallResponse(payload, process.cwd(), sessionMemory(sessionId));
    if (response) console.log(response);
  } catch {
    // Fail open: recall is a hint, never a reason to stop an edit.
  }
  process.exit(0);
}
