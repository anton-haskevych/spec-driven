import type { Runner } from "../core/run";
import { sameStart, type ProcessCheck, type ProcStarts } from "./live";
import { statStartTime, systemProcfs, type Procfs } from "./procfs";

const PS_ROW = /^\s*(\d+)\s+(.+?)\s*$/;
const TICKS = /^(?:0|[1-9]\d*)$/;
const PS_TIMEOUT_MS = 5_000;

function psArgs(pids: readonly number[]): string[] {
  return ["ps", "-o", "pid=,lstart=", "-p", pids.join(",")];
}

// Session files record procStart in UTC, while ps prints lstart in the local zone. On Linux the
// file holds clock ticks instead, so each pid answers in both forms.
export function psProcStarts(runner: Runner, procfs: Procfs | null = systemProcfs()): ProcStarts {
  const read: ProcStarts = (pids) => {
    if (pids.length === 0) return new Map();
    const listed = parseProcStarts(runner.run(psArgs(pids), { env: { TZ: "UTC" } }).stdout);
    const starts = new Map<number, string[]>();
    for (const pid of pids) {
      const stat = procfs?.stat(pid);
      const forms = [listed.get(pid), stat && statStartTime(stat)].filter((form): form is string => Boolean(form));
      if (forms.length > 0) starts.set(pid, forms);
    }
    return starts;
  };
  read.verify = verifySessionProcesses(runner, procfs);
  return read;
}

export function parseProcStarts(stdout: string): Map<number, string> {
  const starts = new Map<number, string>();
  for (const line of stdout.split("\n")) {
    const match = PS_ROW.exec(line);
    if (match?.[1] && match[2]) starts.set(Number(match[1]), match[2]);
  }
  return starts;
}

type Probe = (pid: number) => void;

export function verifySessionProcesses(runner: Runner, procfs: Procfs | null = systemProcfs(), probe: Probe = (pid) => process.kill(pid, 0)): ProcessCheck {
  return (sessions) => {
    if (!sessions.length) return { ok: true, value: [] };
    const pids = new Set(sessions.map(({ pid }) => pid));
    for (const pid of pids) {
      if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return { ok: false, reason: "invalid session PID" };
    }
    const { code, stderr, stdout } = runner.run(psArgs([...pids]), { env: { TZ: "UTC", LC_ALL: "C" }, timeoutMs: PS_TIMEOUT_MS });
    const noMatches = code === 1 && !stdout.trim();
    if (stderr.trim() || (code !== 0 && !noMatches)) return { ok: false, reason: `ps failed (exit ${code})` };
    const listed = parseProcStarts(stdout);
    if (listed.size !== stdout.split("\n").filter((line) => line.trim()).length || [...listed.keys()].some((pid) => !pids.has(pid))) {
      return { ok: false, reason: "unexpected ps output" };
    }
    const live = [];
    for (const session of sessions) {
      const { pid, procStart } = session;
      const start = listed.get(pid);
      const stat = procfs?.stat(pid);
      if (!start && stat === undefined && (noMatches || listed.size > 0) && confirmedAbsent(pid, probe)) continue;
      const match = matchesProcess(pid, procStart, start, stat);
      if (match === undefined) return { ok: false, reason: `cannot verify start of PID ${pid}` };
      if (match) live.push(session);
    }
    return { ok: true, value: live };
  };
}

// ps omits stale PIDs even in successful batches. Only ESRCH proves a missing row is safe to ignore.
function confirmedAbsent(pid: number, probe: Probe): boolean {
  try {
    probe(pid);
    return false;
  } catch (cause) {
    return cause instanceof Error && "code" in cause && cause.code === "ESRCH";
  }
}

function matchesProcess(pid: number, recorded: string, start: string | undefined, stat: string | undefined): boolean | undefined {
  if (sameStart(start, recorded)) return true;
  if (start && !validStart(start)) return undefined;
  if (!TICKS.test(recorded)) return start && validStart(recorded) ? false : undefined;
  if (!stat?.startsWith(`${pid} (`) || !stat.includes(") ")) return undefined;
  const ticks = statStartTime(stat);
  return ticks && TICKS.test(ticks) ? ticks === recorded : undefined;
}

export function validStart(value: string): boolean {
  const [weekday, day, month, year, time] = new Date(value + " UTC").toUTCString().split(" ");
  return sameStart(`${weekday?.slice(0, 3)} ${month} ${Number(day)} ${time} ${year}`, value);
}
