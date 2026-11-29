import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile } from "../core/session-state";
import { gitRoot, isSpecDocPath } from "../core/spec-folders";

// hooks/hooks.json's PostToolUse matcher lists exactly these (pinned by plugin-hooks-wiring.test.ts).
export const RECORDED_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit"] as const;

export interface SpecWrite {
  root: string;
  path: string;
}

const RECORDED = new Set<string>(RECORDED_TOOLS);
const SPEC_ROOT_SEGMENT = "/docs/specs/";

// Runs after every edit in every session: a string check rejects most writes before touching the disk. The
// root comes from the file's own folder, not payload.cwd, which follows the session's cd.
export function specWriteOf(payload: unknown, exists: (path: string) => boolean = existsSync): { session: string; write: SpecWrite } | undefined {
  if (!isRecord(payload) || !RECORDED.has(String(payload.tool_name)) || typeof payload.session_id !== "string") return undefined;
  const input = isRecord(payload.tool_input) ? payload.tool_input : {};
  const rawPath = typeof input.file_path === "string" ? input.file_path : input.notebook_path;
  if (typeof rawPath !== "string") return undefined;
  const file = resolve(typeof payload.cwd === "string" ? payload.cwd : "/", rawPath);
  if (!file.includes(SPEC_ROOT_SEGMENT)) return undefined;
  const root = gitRoot(dirname(file), exists);
  if (root === undefined) return undefined;
  const path = relative(root, file);
  return isSpecDocPath(path) ? { session: payload.session_id, write: { root, path } } : undefined;
}

export function recordSpecWrite(payload: unknown, dir = tmpdir(), exists: (path: string) => boolean = existsSync): void {
  const recorded = specWriteOf(payload, exists);
  if (recorded) appendFileSync(writesFile(recorded.session, dir), `${JSON.stringify(recorded.write)}\n`);
}

export function readSpecWrites(sessionId: string, dir = tmpdir()): SpecWrite[] {
  const seen = new Map<string, SpecWrite>();
  for (const line of readLines(writesFile(sessionId, dir))) {
    const write = parseWrite(line);
    if (write) seen.set(`${write.root}\0${write.path}`, write);
  }
  return [...seen.values()];
}

function writesFile(sessionId: string, dir: string): string {
  return sessionStateFile("spec-writes", sessionId, { dir, ext: "jsonl" });
}

function parseWrite(line: string): SpecWrite | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    return isRecord(parsed) && typeof parsed.root === "string" && typeof parsed.path === "string" ? { root: parsed.root, path: parsed.path } : undefined;
  } catch {
    return undefined;
  }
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
    recordSpecWrite(raw.trim() ? JSON.parse(raw) : undefined);
  } catch (error) {
    // Fail open: a recorder never stands in an edit's way. stderr on exit 0 reaches the hook log, not Claude.
    console.error(`spec-writes: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(0);
}
