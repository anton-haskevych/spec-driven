import { expect, test } from "bun:test";
import { crewWait } from "../commands/crew/wait";
import { waitLoop } from "../crew/wait-loop";
import { needOf } from "../crew/rules/worker-need";
import { workerChange, workerFacts, type WatchedWorker } from "../crew/watched-workers";
import type { Liveness } from "../runtime/liveness";
import { fakeClock } from "./fake-clock";
import { strictRunner } from "./stub-runner";
import { waitDeps } from "./wait-deps";

const running: Liveness = { kind: "running" };
const ended: Liveness = { kind: "ended", proof: "process-gone" };
const worker = (id: string, liveness: Liveness = running, more: Partial<WatchedWorker> = {}): WatchedWorker =>
  ({ id, title: "alpha execute 1", sessionId: id + "-0", liveness, ...more });
const request = { ids: [], intervalMs: 20_000, remoteMs: 60_000, timeoutMs: 1_800_000 };

// Each read gives the next answer, and the last one stays.
const reads = (...answers: (WatchedWorker[] | string)[]) => ({ async read() {
  const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
  if (typeof answer === "string") throw Error(answer);
  return answer;
} });

test.each([
  ["works", worker("w"), "nothing"],
  ["shows a dialog", worker("w", running, { waitingFor: "permission" }), "person"],
  ["ended its turn and holds its phase", worker("w", running, { turnEnded: true }), "turn-ended"],
  ["ended", worker("w", ended), "ended"],
  ["cannot be read", worker("w", { kind: "unknown", reason: "no list" }), "unknown"],
  ["was only just started", worker("w", { kind: "unknown", reason: "just started", starting: true }), "nothing"],
] as const)("a worker that %s", (_, row, need) => {
  expect(needOf(row).kind).toBe(need);
  expect(workerChange(new Map(), [row])).toHaveLength(need === "nothing" ? 0 : 1);
});

test("a handled worker stays quiet until what it needs or its session changes", () => {
  const asks = worker("w", running, { waitingFor: "permission" });
  const before = workerFacts([asks]);
  expect(workerChange(before, [asks])).toEqual([]);
  expect(workerChange(before, [{ ...asks, waitingFor: "approval" }])).toHaveLength(1);
  expect(workerChange(before, [{ ...asks, sessionId: "other" }])).toHaveLength(1);
  expect(workerChange(before, [worker("w")]), "it works again").toHaveLength(1);
  const unread = (reason: string) => worker("w", { kind: "unknown", reason });
  expect(workerChange(workerFacts([unread("after 12 ms")]), [unread("after 13 ms")])).toEqual([]);
});

test("a change is reported within seconds, with who it was", async () => {
  const clock = fakeClock();
  const line = await waitLoop(request, clock, reads([worker("a"), worker("b")], [worker("a"), worker("b")], [worker("a", ended), worker("b")]));
  expect(line).toStartWith("a alpha execute 1 · not running");
  expect(clock.now()).toBeLessThanOrEqual(5_000);
});

test("one bad read is read again, and only a lasting one ends the wait", async () => {
  expect(await waitLoop(request, fakeClock(), reads([worker("a")], "list busy", [worker("a", ended)]))).toContain("not running");
  const clock = fakeClock();
  expect(await waitLoop(request, clock, reads("no session list"))).toBe("Observation unavailable · no session list");
  expect(clock.now()).toBeLessThan(20_000);
});

test("nothing changed by the timeout is the heartbeat", async () => {
  const clock = fakeClock();
  expect(await waitLoop({ ...request, timeoutMs: 60_000 }, clock, reads([worker("a")]))).toBe("heartbeat");
  expect(clock.now()).toBe(60_000);
});

test("ids are argv words, never a shell-split string; none is a usage line", async () => {
  const wait = (...args: string[]) => crewWait("/repo", args, waitDeps("/repo", { runner: strictRunner([]) }));
  expect(await wait("a1 b2")).toBe("crew wait: not a session id: a1 b2");
  expect(await wait()).toStartWith("usage: crew wait");
  expect(await wait("a1", "--timeout", "soon")).toBe("crew wait: --timeout and --interval take a duration like 30m, 20s or 1h");
});
