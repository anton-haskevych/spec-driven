import { afterEach, beforeEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { launchFacts, reservationFacts, claimFacts } from "../crew/worker-facts";
import type { ReservedWorker } from "../crew/reservations-document";
import type { RunResult } from "../core/run";
import { readWorkers } from "../crew/gather-liveness";
import { readClaudeWorkers } from "../runtime/claude/workers";
import { livenessOf, type WorkerFacts } from "../runtime/liveness";
import { claudeIn, crewDepsOn } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const NOW = new Date("2026-12-21T12:00:00Z");
const OLD = "2026-12-21T10:00:00Z";
const START = "Thu Oct  1 22:53:33 2026";
const LATER = "Fri Oct  2 09:00:00 2026";
const WORKER = "a1234567";
const SESSION = WORKER + "-1234-4567-8912-123456789abc";
const OTHER = "b1234567";

let home: Tree;
let ps: Partial<RunResult>;
beforeEach(() => {
  home = createTree("claude-home-");
  ps = { stdout: `1001 ${START}\n` };
  home.write("sessions/1001.json", session(1001, OWN));
  job();
});
afterEach(() => home.cleanup());

const session = (pid: number, sessionId: string, more = {}) =>
  JSON.stringify({ pid, sessionId, cwd: "/work", procStart: START, updatedAt: OLD, status: "busy", ...more });
const job = (more = {}, id = WORKER) =>
  home.write(`jobs/${id}/state.json`, JSON.stringify({ sessionId: id + SESSION.slice(8), name: "alpha execute 1", state: "working", updatedAt: OLD, ...more }));
const live = (...pids: number[]) => { ps = { stdout: pids.map(pid => `${pid} ${START}\n`).join("") }; };
const gone = (pid: number) => { if (pid !== 4004) throw Object.assign(Error("gone"), { code: "ESRCH" }); };

function read(confirmed?: string, claudeHome = home.root) {
  const deps = crewDepsOn(stubRunner([]), { env, now: () => NOW, claudeHome });
  deps.hosts.claude = claudeIn(() => deps, () => readClaudeWorkers(home.root, stubRunner([[["ps"], ps]]), NOW, gone));
  return readWorkers(deps, home.root, confirmed);
}
function answer(facts: WorkerFacts) {
  const liveness = livenessOf(facts);
  return liveness.kind === "running" ? "running" : liveness.kind === "ended" ? liveness.proof : "? " + liveness.reason;
}
const row = (id = WORKER, at = OLD) => answer(launchFacts(read(), { id, at }));

test("a job saved as working or blocked ends once its process is gone, replaced or missing", () => {
  for (const state of ["working", "blocked"]) {
    job({ state });
    expect(row()).toBe("not-running");
    home.write("sessions/1002.json", session(1002, SESSION));
    expect(row()).toBe("process-gone");
    ps = { stdout: `1001 ${START}\n1002 ${LATER}\n` };
    expect(row()).toBe("pid-reused");
    live(1001, 1002);
    expect(row()).toBe("running");
    rmSync(join(home.root, "sessions/1002.json"));
    live(1001);
  }
  expect(row("c1234567")).toBe("not-running");
});

test("a live process wins over a finished job and over an older record of the same worker", () => {
  job({ state: "done" });
  expect(row()).toBe("job-settled");
  home.write("sessions/1002.json", session(1002, SESSION));
  home.write("sessions/1003.json", session(1003, "d1234567-other", { jobId: WORKER }));
  live(1001, 1003);
  expect(row()).toBe("running");
});

test("an idle process ends with its finished job, unless something is unread or it has work in flight", () => {
  const idle = { tasks: 0, queued: 0, drainableMonitors: 0, kinds: [] };
  const reserved = (claim: "held" | "released") => answer(reservationFacts({ ...read(), claimNow: () => claim },
    { state: "outcome-unknown", session: { id: SESSION, source: { runtime: "claude", key: "claude-code" } },
      reservation: { machine: "mac", source: { runtime: "claude", key: "claude-code" }, run: "run.md" } } as ReservedWorker, OLD));
  live(1001, 1002);
  const status = (value: string) => home.write("sessions/1002.json", session(1002, SESSION, { status: value }));
  status("idle");
  job({ state: "done" });
  expect([row(), reserved("released"), reserved("held")]).toEqual(["job-settled", "job-settled", "running"]);
  home.write("spec-board/claims/alpha#1.json", JSON.stringify({ spec: "alpha", phase: "1", sessionId: SESSION, workspace: "/work", claimedAt: OLD }));
  expect(row(), "a bare row whose session still holds a claim").toBe("running");
  rmSync(join(home.root, "spec-board"), { recursive: true });
  job({ state: "blocked", inFlight: idle });
  expect([row(), reserved("released"), reserved("held")]).toEqual(["running", "handed-off", "running"]);
  for (const inFlight of [undefined, { ...idle, tasks: 1 }, { ...idle, kinds: ["monitor"] }]) {
    job({ state: "blocked", inFlight });
    expect(reserved("released"), JSON.stringify(inFlight)).toBe("running");
  }
  const watch = { ...idle, tasks: 1, kinds: ["artifact_watch"] };
  for (const [state, ended] of [["blocked", "handed-off"], ["done", "job-settled"]] as const) {
    job({ state, inFlight: watch });
    expect(reserved("released"), "an artifact watch wakes nobody").toBe(ended);
    for (const busy of [{ queued: 1 }, { drainableMonitors: 1 }, { kinds: ["artifact_watch", "local_bash"] }, { kinds: ["something_new"] }, { kinds: [] }]) {
      job({ state, inFlight: { ...watch, ...busy } });
      expect(reserved("released"), state + JSON.stringify(busy)).toBe("running");
    }
  }
  // Worker 1d46c728 on December 22 handed off, and Claude kept its job as working because of its last words.
  job({ state: "working", inFlight: idle });
  expect([row(), reserved("released"), reserved("held")]).toEqual(["running", "handed-off", "running"]);
  for (const change of [{ inFlight: undefined }, { inFlight: { ...idle, queued: 1 } }, { inFlight: idle, updatedAt: NOW.toISOString() }]) {
    job({ state: "working", ...change });
    expect(reserved("released"), JSON.stringify(change)).toBe("running");
  }
  job({ state: "blocked", inFlight: idle });
  // A permission prompt, a background shell and a new turn.
  for (const value of ["waiting", "shell", "busy"]) {
    status(value);
    expect(reserved("released"), value).toBe("running");
  }
  status("idle");
  home.write("sessions/4004.json", "{");
  expect(reserved("released")).toStartWith("? ");
});

test("a worker sent or changed under two minutes ago is not judged, and neither is an unreadable time", () => {
  for (const at of ["2026-12-21T11:59:00Z", "2026-12-21T12:30:00Z", "then"]) expect(row(WORKER, at)).toBe("? just started");
  job({ updatedAt: "2026-12-21T11:59:00Z" });
  expect(row()).toBe("? just started");
});

test("a damaged file affects its own worker only, or names itself when nobody can tell whose it is", () => {
  home.write(`jobs/${WORKER}/state.json`, "{");
  expect(row()).toBe(`? cannot read ${home.root}/jobs/${WORKER}/state.json`);
  expect(row(OTHER)).toBe("not-running");
  job({ state: "done" });
  home.write("sessions/1002.json", "{");
  expect(row(), "its process is gone").toBe("job-settled");
  home.write("sessions/4004.json", "{");
  expect(row(), "it may have resumed the job").toBe(`? cannot read ${home.root}/sessions/4004.json`);
});

test("no failed read ever ends a worker", () => {
  const holds = (why: string) => { for (const state of ["working", "done"]) { job({ state }); expect(row(), why).toStartWith("? "); } };
  for (const broken of [{ code: 127 }, { code: 1, stderr: "denied" }, { stdout: "1001" }, { stdout: "" }]) {
    ps = broken;
    holds(JSON.stringify(broken));
  }
  live(1001);
  home.write("sessions/1001.json", session(1001, "someone-else"));
  holds("own session missing");
  rmSync(join(home.root, "sessions"), { recursive: true });
  holds("no sessions folder");
  home.write("sessions/1001.json", session(1001, OWN));
  rmSync(join(home.root, "jobs"), { recursive: true });
  expect(row()).toBe(`? no ${home.root}/jobs`);
});

test("a session sent to the background is answered by its job", () => {
  home.write("sessions/1002.json", session(1002, OTHER + "-tab", { parkedJobId: WORKER }));
  live(1001, 1002);
  const claim = () => answer(claimFacts(read(), { claim: { sessionId: OTHER + "-tab" }, status: "live" }));
  expect(claim()).toBe("not-running");
  home.write("sessions/1003.json", session(1003, SESSION));
  live(1001, 1002, 1003);
  expect(claim()).toBe("running");
});

test("another Claude home judges nobody, and only a confirmed one serves a caller without a session", () => {
  const readings = (confirmed?: string) => answer(launchFacts(read(confirmed), { id: WORKER, at: OLD }));
  expect(readings(home.root)).toBe("not-running");
  expect(readings("/other/.claude")).toContain("another Claude home");
});

test("a reservation holds until its worker is known, and one that took its phase itself needs no row", () => {
  const reservation = { machine: "mac", source: { runtime: "claude", key: "claude-code" }, run: "run.md" };
  const reserved = (more: object, extra = {}) => answer(reservationFacts(read(),
    { state: "outcome-unknown", reservation: { ...reservation, ...extra }, ...more } as ReservedWorker));
  const session = { session: { id: SESSION, source: reservation.source } };
  expect(reserved({})).toBe("? not started yet");
  expect(reserved(session)).toBe("? just started");
  expect(reserved(session, { run: "independent/x" })).toBe("not-running");
  expect(reserved(session, { machine: "other" })).toBe("? runs on another computer");
});

test("the list tells tabs from jobs, limits a damaged job to its own row, and says when it hides somebody", () => {
  const list = () => readClaudeWorkers(home.root, stubRunner([[["ps"], ps]]), NOW, gone);
  home.write("sessions/1002.json", session(1002, "c1234567-tab", { name: "alpha execute 2" }));
  live(1001, 1002);
  const about = ({ id, title, tab, facts }: ReturnType<typeof list>["listed"][number]) => [id, title, tab, livenessOf(facts).kind];
  expect(list().listed.map(about)).toEqual([[WORKER, "alpha execute 1", undefined, "ended"], [OWN.split("-")[0], undefined, true, "running"], ["c1234567", "alpha execute 2", true, "running"]]);
  home.write(`jobs/${OTHER}/state.json`, "{");
  const damaged = list();
  expect(damaged.incomplete).toBeUndefined();
  expect(about(damaged.of(OTHER))).toEqual([OTHER, undefined, undefined, "unknown"]);
  expect(about(damaged.of(WORKER))).toEqual([WORKER, "alpha execute 1", undefined, "ended"]);
  home.write("jobs/not-an-id/state.json", "{");
  expect(list().incomplete).toContain("not-an-id");
  rmSync(join(home.root, "jobs"), { recursive: true });
  rmSync(join(home.root, "sessions"), { recursive: true });
  expect([list().listed, list().incomplete], "a home nobody used yet hides nobody").toEqual([[], undefined]);
});
