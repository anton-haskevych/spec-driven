import { renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// In tmpdir: it goes at reboot, and nothing lands in the git common dir.
export function sessionStateFile(kind: string, sessionId: string, dir = tmpdir(), ext = "json"): string {
  return join(dir, `spec-driven-${kind}-${sessionId.replace(/[^\w-]/g, "")}.${ext}`);
}

// Parallel tool calls run a hook concurrently: a rename never leaves a half-written file to read.
export function writeAtomically(file: string, text: string): void {
  const scratch = `${file}.${process.pid}`;
  writeFileSync(scratch, text);
  renameSync(scratch, file);
}
