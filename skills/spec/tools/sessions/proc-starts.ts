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

// `ps` takes 40 ms, and a tick asks about the same sessions a dozen times. What it said last about a pid that ran the session
// in its file, by who was asked.
const seenRunning = new WeakMap<Runner, Map<number, { procStart: string; at: number }>>();
const REMEMBERED_MS = 60_000;

// Whether a session runs for sure. Whoever ended or was replaced is never remembered, because somebody acts on that.
function runningSessions(runner: Runner, probe: Probe | undefined, now: () => number) {
  const seen = seenRunning.get(runner) ?? new Map<number, { procStart: string; at: number }>();
  seenRunning.set(runner, seen);
  return {
    has({ pid, procStart }: ProcessSession): boolean {
      const last = seen.get(pid), age = now() - (last?.at ?? 0);
      return last?.procStart === procStart && age >= 0 && age < REMEMBERED_MS && probeProcess(pid, probe) === "alive";
    },
    saw: ({ pid, procStart }: ProcessSession) => void seen.set(pid, { procStart, at: now() }),
  };
}

// Every session with what became of its process. "reused": the pid now belongs to another process.
export function checkSessionProcesses(runner: Runner, procfs: Procfs | null = systemProcfs(), probe?: Probe, now: () => number = Date.now) {
  return (sessions: readonly ProcessSession[]): Result<CheckedSession[]> => {
    const running = runningSessions(runner, probe, now);
    const pids = new Set(sessions.filter((session) => !running.has(session)).map(({ pid }) => pid).filter(validPid));
    if (!pids.size) return { ok: true, value: sessions.map(session => ({ session, verdict: validPid(session.pid) ? "live" : invalidPid })) };
    const { code, stderr, stdout } = runner.run(psArgs([...pids]), { env: { TZ: "UTC", LC_ALL: "C" }, timeoutMs: PS_TIMEOUT_MS });
    const noMatches = code === 1 && !stdout.trim();
    if (stderr.trim() || (code !== 0 && !noMatches)) return { ok: false, reason: `ps failed (exit ${code})` };
    const listed = parseProcStarts(stdout);
    if (listed.size !== stdout.split("\n").filter((line) => line.trim()).length || [...listed.keys()].some((pid) => !pids.has(pid))) {
      return { ok: false, reason: "unexpected ps output" };
    }
    const verdictOf = ({ pid, procStart }: ProcessSession): SessionVerdict => {
      if (!validPid(pid)) return invalidPid;
      if (!pids.has(pid)) return "live";
      const start = listed.get(pid);
      const stat = procfs?.stat(pid);
      // ps omits stale PIDs even in successful batches, so a missing row needs its own proof.
      if (!start && stat === undefined && (noMatches || listed.size > 0) && probeProcess(pid, probe) === "gone") return "gone";
      const match = matchesProcess(pid, procStart, start, stat);
      return match === undefined ? { unread: `cannot verify start of PID ${pid}` } : match ? "live" : "reused";
    };
    const checked = sessions.map((session) => ({ session, verdict: verdictOf(session) }));
    for (const { session, verdict } of checked) if (verdict === "live" && pids.has(session.pid)) running.saw(session);
    return { ok: true, value: checked };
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
