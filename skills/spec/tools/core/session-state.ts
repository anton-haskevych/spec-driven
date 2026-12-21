import { AsyncLocalStorage } from "node:async_hooks";
import { renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// In tmpdir: it goes at reboot, and nothing lands in the git common dir.
export interface StateFileOptions {
  dir?: string;
  ext?: string;
}

export function sessionStateFile(kind: string, sessionId: string, { dir = tmpdir(), ext = "json" }: StateFileOptions = {}): string {
  return join(dir, `spec-driven-${kind}-${sessionId.replace(/[^\w-]/g, "")}.${ext}`);
}

type StagedWrite = (scratch: string, text: string) => void;
const observers = new AsyncLocalStorage<ReadonlyMap<string, StagedWrite>>();

export function withStagedWrite<T>(path: string, observe: StagedWrite, action: () => T) {
  return observers.run(new Map(observers.getStore()).set(path, observe), action);
}

// Parallel tool calls run a hook concurrently: a rename never leaves a half-written file to read.
export function writeAtomically(file: string, text: string): void {
  const scratch = `${file}.${process.pid}`;
  writeFileSync(scratch, text);
  observers.getStore()?.get(file)?.(scratch, text);
  renameSync(scratch, file);
}
