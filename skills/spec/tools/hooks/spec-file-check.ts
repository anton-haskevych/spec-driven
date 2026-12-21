import { isAbsolute, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { findProjectDir } from "../core/spec-folders";
import { formatIssues, type Issue } from "../doctor/issue";
import { createFileChecker } from "../doctor/file-check";
import { systemRunner, type Runner } from "../core/run";

const WATCHED_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

export function issuesForWrittenFile(filePath: string, projectDir: string, runner: Runner = systemRunner, readOnlyBoard = false): Issue[] {
  return createFileChecker(projectDir, runner, readOnlyBoard)(filePath);
}

export function hookResponse(payload: unknown, fallbackDir: string, runner: Runner = systemRunner): string | undefined {
  if (!isRecord(payload) || !WATCHED_TOOLS.has(String(payload.tool_name))) return undefined;
  const input = payload.tool_input;
  const rawPath = isRecord(input) ? input.file_path : undefined;
  if (typeof rawPath !== "string") return undefined;

  const projectDir = findProjectDir(typeof payload.cwd === "string" ? payload.cwd : fallbackDir);
  const filePath = isAbsolute(rawPath) ? rawPath : join(projectDir, rawPath);
  const errors = issuesForWrittenFile(filePath, projectDir, runner).filter((issue) => issue.severity === "error");
  if (errors.length === 0) return undefined;

  const reason = `spec doctor found problems in the file you just wrote:\n${formatIssues(errors, projectDir)}\nFix them before moving on.`;
  return JSON.stringify({ decision: "block", reason });
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const response = raw.trim() ? hookResponse(JSON.parse(raw), process.cwd()) : undefined;
    if (response) console.log(response);
  } catch {
    // Fail open: a broken check must never interrupt the session.
  }
  process.exit(0);
}
