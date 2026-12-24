import { expect, test } from "bun:test";
import type { Worker } from "../crew/rules/crews";
import { hear } from "../crew/rules/heard";
import { standstillMark } from "../crew/rules/standstill";

const worker = (target: string, state: Worker["state"], leftAt?: number): Worker =>
  ({ id: "w" + target, project: "p", run: "r", host: "claude", kind: "execute", spec: "alpha", target, title: `alpha execute ${target}`, madeAt: 0, state, ...(leftAt !== undefined && { leftAt }) });
const markOf = (now: Worker[], more: Partial<Parameters<typeof standstillMark>[0]> = {}) => standstillMark({ state: "running", before: now, now, waits: false, ...more });
const gone = worker("1", "ended", 10);

test("a crew stands still only with nobody out and nothing on its way", () => {
  expect(markOf([gone])).toBeDefined();
  expect(markOf([])).toBeUndefined();
  for (const state of ["starting", "uncertain", "started"] as const) expect(markOf([gone, worker("2", state)])).toBeUndefined();
  expect(markOf([gone], { waits: true })).toBeUndefined();
  expect(markOf([gone], { state: "paused" })).toBeUndefined();
  expect(markOf([gone], { state: "finished" })).toBeUndefined();
  // Another crew's tick closed it after this one had chosen.
  expect(markOf([gone], { before: [worker("1", "started")] })).toBeUndefined();
});

test("each worker that leaves last makes a new standstill, and a start that keeps failing makes one", () => {
  const later = worker("2", "ended", 20);
  expect(markOf([gone, later])).not.toBe(markOf([gone]));
  // The first one was woken and left again.
  expect(markOf([worker("1", "ended", 30), later])).not.toBe(markOf([gone, later]));
  const failed = markOf([gone, worker("2", "withdrawn", 20)]);
  expect(failed).not.toBe(markOf([gone]));
  expect(markOf([gone, worker("2", "withdrawn", 20), worker("2", "withdrawn", 30)])).toBe(failed);
});

test("who takes a crew over hears of its standstill again", () => {
  const findings = { left: [], open: [], retry: false, now: 1, standstill: { mark: "m", line: "Nobody is at work." } };
  const { heard } = hear(undefined, { ...findings, by: "first", background: false });
  expect(hear(heard, { ...findings, by: "first", background: true }).heard.news).toBeUndefined();
  expect(hear(heard, { ...findings, by: "next", background: true }).heard).toMatchObject({ news: true, standstill: "Nobody is at work." });
});
