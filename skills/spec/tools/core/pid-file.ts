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


// How a process signs what it holds in the hub.
export const processHolder = (pid: number) => `process ${pid}`;

export function processGone(holder: string): boolean {
  const pid = /^process (\d+)$/.exec(holder)?.[1];
  return pid !== undefined && probeProcess(Number(pid)) === "gone";
}
