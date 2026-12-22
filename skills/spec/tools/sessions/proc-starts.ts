import { probeProcess, type Probe } from "../core/pid-file";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { sameStart, type ProcessCheck, type ProcessSession, type ProcStarts } from "./live";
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

export type SessionVerdict = "live" | "gone" | "reused" | { unread: string };
export interface CheckedSession { session: ProcessSession; verdict: SessionVerdict }

export function verifySessionProcesses(runner: Runner, procfs?: Procfs | null, probe?: Probe): ProcessCheck {
  const check = checkSessionProcesses(runner, procfs, probe);
  return (sessions) => {
    const checked = check(sessions);
    if (!checked.ok) return checked;
    const live: ProcessSession[] = [];
    for (const { session, verdict } of checked.value) {
      if (typeof verdict === "object") return { ok: false, reason: verdict.unread };
      if (verdict === "live") live.push(session);
    }
    return { ok: true, value: live };
  };
}

const invalidPid = { unread: "invalid session PID" };
const validPid = (pid: number) => Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;

// Every session with what became of its process. "reused": the pid now belongs to another process.
export function checkSessionProcesses(runner: Runner, procfs: Procfs | null = systemProcfs(), probe?: Probe) {
  return (sessions: readonly ProcessSession[]): Result<CheckedSession[]> => {
    if (!sessions.length) return { ok: true, value: [] };
    const pids = new Set(sessions.map(({ pid }) => pid).filter(validPid));
    if (!pids.size) return { ok: true, value: sessions.map(session => ({ session, verdict: invalidPid })) };
    const { code, stderr, stdout } = runner.run(psArgs([...pids]), { env: { TZ: "UTC", LC_ALL: "C" }, timeoutMs: PS_TIMEOUT_MS });
    const noMatches = code === 1 && !stdout.trim();
    if (stderr.trim() || (code !== 0 && !noMatches)) return { ok: false, reason: `ps failed (exit ${code})` };
    const listed = parseProcStarts(stdout);
    if (listed.size !== stdout.split("\n").filter((line) => line.trim()).length || [...listed.keys()].some((pid) => !pids.has(pid))) {
      return { ok: false, reason: "unexpected ps output" };
    }
    const verdictOf = ({ pid, procStart }: ProcessSession): SessionVerdict => {
      if (!validPid(pid)) return invalidPid;
      const start = listed.get(pid);
      const stat = procfs?.stat(pid);
      // ps omits stale PIDs even in successful batches, so a missing row needs its own proof.
      if (!start && stat === undefined && (noMatches || listed.size > 0) && probeProcess(pid, probe) === "gone") return "gone";
      const match = matchesProcess(pid, procStart, start, stat);
      return match === undefined ? { unread: `cannot verify start of PID ${pid}` } : match ? "live" : "reused";
    };
    return { ok: true, value: sessions.map(session => ({ session, verdict: verdictOf(session) })) };
  };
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
