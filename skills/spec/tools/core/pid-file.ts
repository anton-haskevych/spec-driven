import { readFileSync } from "node:fs";

// A file's trimmed text; absent when it is missing, unreadable or empty.
export function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

export type ProcessState = "alive" | "gone" | "unknown";
export type Probe = (pid: number) => void;

const signalZero: Probe = (pid) => void process.kill(pid, 0);

// Only ESRCH proves that nobody has this pid. EPERM is somebody else's process.
export function probeProcess(pid: number, probe: Probe = signalZero): ProcessState {
  try {
    probe(pid);
    return "alive";
  } catch (cause) {
    const code = cause instanceof Error && "code" in cause ? cause.code : undefined;
    return code === "ESRCH" ? "gone" : code === "EPERM" ? "alive" : "unknown";
  }
}

// Reads an unclear error as dead. A pid can be reused, so callers that can also ask the
// process itself (a health route) should.
export function isAlive(pid: number): boolean {
  return probeProcess(pid) === "alive";
}

// The pid a pid file names, when that process is still running.
export function livePid(path: string): number | undefined {
  const pid = Number(readText(path));
  return Number.isInteger(pid) && pid > 0 && isAlive(pid) ? pid : undefined;
}
