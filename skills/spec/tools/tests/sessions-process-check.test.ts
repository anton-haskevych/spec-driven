import { expect, test } from "bun:test";
import type { Runner, RunResult } from "../core/run";
import { loadLiveSessions, loadSessionProcesses } from "../sessions/live";
import { checkSessionProcesses, psProcStarts, verifySessionProcesses } from "../sessions/proc-starts";
import type { Procfs } from "../sessions/procfs";
import { liveSession } from "./factories";
import { stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const procStart = "Thu Oct  1 22:53:33 2026";
const parked = liveSession({ pid: 1001, procStart, parkedJobId: "parked" });
const resumed = liveSession({ pid: 1002, procStart, updatedAt: new Date(parked.updatedAt.getTime() + 1) });
const row = `${parked.pid} ${procStart}\n`;
const probeError = (code: string) => () => { throw Object.assign(new Error(code), { code }); };
const gone = probeError("ESRCH");

function check(ps: Partial<RunResult>, probe: (pid: number) => boolean = gone, procfs: Procfs | null = null) {
  return verifySessionProcesses(stubRunner([[["ps"], ps]]), procfs, probe);
}

test("display keeps one session but prune checks both launch directories and both current directories", () => {
  const home = createTree();
  try {
    for (const session of [parked, resumed]) home.write(`sessions/${session.pid}.json`, JSON.stringify(session));
    const runner = stubRunner([[["ps"], { stdout: row + `${resumed.pid} ${procStart}\n` }]]);
    const display = loadLiveSessions(home.root, psProcStarts(runner, null));
    expect(display.ok && display.value.map((session) => session.pid)).toEqual([resumed.pid]);
    const processes = loadSessionProcesses(home.root, verifySessionProcesses(runner, null), (pids) => new Map(pids.map((pid) => [pid, `/start/${pid}`])));
    expect(processes.ok && processes.value.map(({ pid, startDir }) => [pid, startDir])).toEqual([[1001, "/start/1001"], [1002, "/start/1002"]]);
  } finally {
    home.cleanup();
  }
});

test("ps failure, inconsistent exit status, truncated rows, duplicates and unexpected PIDs never prove absence", () => {
  const bad: Partial<RunResult>[] = [
    { code: 127 }, { code: 1, stderr: "invalid argument" }, { code: 1, stdout: row },
    { code: 2, stdout: row }, { stdout: row, stderr: "incomplete" }, { stdout: "" },
    { stdout: "1001" }, { stdout: "1001 invalid" }, { stdout: "1001 Thu Oct  1 22:53:33 20" },
    { stdout: row + "??" }, { stdout: row + row }, { stdout: row + `1002 ${procStart}\n` },
  ];
  for (const ps of bad) expect(check(ps)([parked]).ok).toBeFalse();
  const home = createTree();
  try {
    home.write("sessions/1001.json", JSON.stringify(parked));
    const broken = stubRunner([[["ps"], { code: 127 }]]);
    expect(loadLiveSessions(home.root, psProcStarts(broken, null)).ok).toBeFalse();
  } finally { home.cleanup(); }
});

test("only ESRCH establishes absence for a missing PID, alone or in a successful batch", () => {
  for (const probe of [() => true, () => false, probeError("EPERM"), probeError("ENOSYS"), probeError("EIO")]) {
    expect(check({ code: 1 }, probe)([parked]).ok).toBeFalse();
    expect(check({ stdout: row }, probe)([parked, resumed]).ok).toBeFalse();
  }
  expect(check({ code: 1 })([parked])).toEqual({ ok: true, value: [] });
  expect(check({ stdout: row })([parked, resumed])).toEqual({ ok: true, value: [parked] });
});

test("invalid PIDs never reach ps or an OS probe", () => {
  const runner = stubRunner([]);
  let probed = false;
  const inspect = verifySessionProcesses(runner, null, () => (probed = true));
  for (const pid of [0, -1, 1.5, NaN, Infinity, 2 ** 31]) expect(inspect([liveSession({ pid, procStart })]).ok).toBeFalse();
  expect(runner.calls).toEqual([]);
  expect(probed).toBeFalse();
});

test("only comparable starts establish PID reuse", () => {
  expect(check({ stdout: "1001 Fri Oct  2 09:00:00 2026\n" })([parked])).toEqual({ ok: true, value: [] });
  expect(check({ stdout: row })([{ ...parked, procStart: "??" }]).ok).toBeFalse();
});

test("each session keeps its own verdict, and one failed ps gives none", () => {
  const reused = { ...resumed, procStart: "Wed Sep 30 10:00:00 2026" };
  const departed = liveSession({ pid: 1003, procStart });
  const verdicts = (ps: Partial<RunResult>) => checkSessionProcesses(stubRunner([[["ps"], ps]]), null, gone)([parked, reused, departed]);
  const read = verdicts({ stdout: row + `1002 ${procStart}\n` });
  expect(read.ok && read.value.map(({ session, verdict }) => [session.pid, verdict]))
    .toEqual([[1001, "live"], [1002, "reused"], [1003, "gone"]]);
  expect(verdicts({ code: 127 }).ok).toBeFalse();
});

test("Linux ticks need the running process's stat even when ps reports a calendar start", () => {
  const linux = { ...parked, procStart: "6610043" };
  const fs = (stat: string): Procfs => ({ stat: () => stat, environ: () => undefined });
  const stat = "1001 (claude (main)) S 1136281 6610043 1136281 34816 6610043 4194560 12 0 0 0 5 2 0 0 20 0 11 0 6610043 1 2 3";
  for (const ps of [{ stdout: row }, { code: 1 }, { stdout: "" }]) {
    expect(check(ps, gone, fs(stat))([linux])).toEqual({ ok: true, value: [linux] });
    expect(check(ps, gone, fs(stat))([{ ...linux, procStart: "123" }])).toEqual({ ok: true, value: [] });
  }
  for (const procfs of [null, fs("1001 (claude) S"), fs(stat.replace("6610043 1 2", "oops 1 2"))]) {
    expect(check({ stdout: row }, gone, procfs)([linux]).ok).toBeFalse();
  }
});

test("a session that was seen running is not asked about again for a minute, and only that is remembered", () => {
  const later = "Fri Oct  2 09:00:00 2026", next = liveSession({ pid: parked.pid, procStart: later });
  let now = 0, running: Partial<RunResult> = { stdout: row };
  const asked: string[] = [], dead = new Set<number>();
  const runner: Runner = { run(argv) { asked.push(argv.at(-1)!); return { code: 0, stdout: "", stderr: "", ...running }; } };
  const probe = (pid: number) => { if (dead.has(pid)) gone(); };
  // As the callers do it: each makes a check of its own.
  const verdicts = (...sessions: (typeof parked)[]) => {
    const checked = checkSessionProcesses(runner, null, probe, () => now)(sessions);
    return checked.ok ? checked.value.map(({ verdict }) => verdict) : checked.reason;
  };
  const asks = (work: () => unknown) => { const before = asked.length, said = work(); return [said, asked.slice(before)]; };
  expect(asks(() => [verdicts(parked), verdicts(parked)])).toEqual([[["live"], ["live"]], ["1001"]]);
  now = 60_000;
  expect(asks(() => verdicts(parked))).toEqual([["live"], ["1001"]]);

  // Only the new one is asked about. Without an answer for it nothing is known.
  running = { stdout: `1002 ${procStart}\n` };
  expect(asks(() => verdicts(parked, resumed))).toEqual([["live", "live"], ["1002"]]);
  now = 119_999;
  running = { code: 127 };
  expect(asks(() => verdicts(parked, { ...resumed, pid: 1003 }))).toEqual(["ps failed (exit 127)", ["1003"]]);

  // The number was given to another session.
  running = { stdout: `1001 ${later}\n` };
  expect(asks(() => [verdicts(next, parked), verdicts(next)])).toEqual([[["live", "reused"], ["live"]], ["1001"]]);
  dead.add(1001);
  running = { code: 1 };
  expect(asks(() => [verdicts(next), verdicts(next)])).toEqual([[["gone"], ["gone"]], ["1001", "1001"]]);
});
