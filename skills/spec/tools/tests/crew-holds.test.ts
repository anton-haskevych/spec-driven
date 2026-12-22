import { expect, test } from "bun:test";
import { awaitedWork } from "../crew/held-work";
import { describeHold, holdsOf } from "../crew/holds";
import type { CodexFacts } from "../runtime/liveness";
import type { CodexReading, WorkerReadings } from "../crew/worker-facts";
import type { ReleasedLaunch } from "../crew/launch-released";
import { heldClaim } from "./factories";
import { launches, OLD_THREAD, RESERVED_RUNNING, RESERVED_UNFINISHED, ROW_ONLY_RUNNING, workers } from "./crew-orphan-rows";

const unread = (reason: string): CodexFacts => ({ runtime: "codex", turn: { unread: reason } });
const finished = (shutdown: "verified" | { unread: string }): CodexFacts => ({ runtime: "codex", turn: "finished", shutdown });

const [running, unfinished] = workers;
const old: CodexReading = { ref: { thread: OLD_THREAD, title: "invoices execute 4" }, facts: finished({ unread: "worker terminal shutdown unverified" }) };

function readings(codex: CodexReading[] = [
  { ref: { thread: RESERVED_RUNNING, title: "", handle: running!.handle }, facts: { runtime: "codex", turn: "running" } },
  { ref: { thread: RESERVED_UNFINISHED, title: "", handle: unfinished!.handle }, facts: unread("its last turn never finished") }, old,
]): WorkerReadings {
  return { codex, messageNow: () => undefined, claimNow: () => "none", holdsClaim: () => false, now: new Date("2026-12-21T12:00:00Z"), host: "mac",
    claude: { jobs: new Map(), processes: [{ sessionId: ROW_ONLY_RUNNING + "-x", state: "live" }] } };
}
const names = (list: ReturnType<typeof holdsOf>) => list.map(hold => [hold.source, hold.target.spec, hold.liveness.kind === "unknown" ? hold.liveness.reason : hold.liveness.kind]);

test("of 40 old rows exactly the four that may still be worked on hold, each for its own reason", () => {
  expect(launches).toHaveLength(40);
  expect(names(holdsOf({ workers, launches }, readings(), []))).toEqual([
    ["reservation", "catalog", "running"], ["reservation", "toolchain", "its last turn never finished"],
    ["row", "invoices", "worker terminal shutdown unverified"], ["row", "payouts", "running"],
  ]);
});

test("dependents wait on work somebody may still push and on unlanded phases, not on every listed row", () => {
  const holds = holdsOf({ workers, launches }, readings(), []);
  const landed = { kind: "unfinished", missing: "merge-back" } as const;
  const waiting = awaitedWork(holds, { workers }, [{ spec: "old-0", phase: "1", landed }, { spec: "catalog", phase: "7a", landed }]);
  expect(waiting.map(work => work.spec + " " + work.phase)).toEqual(["catalog 7a", "invoices 4", "payouts 2", "old-0 1"]);
  expect(waiting[0]!.reason).toContain("still running");
  expect(waiting[3]!.reason).toContain("merge-back old-0 --push");
});

test("a reservation read before a new message or for another launch keeps holding", () => {
  const facts = finished("verified");
  const reading = { ref: { thread: RESERVED_RUNNING, title: "", handle: running!.handle }, facts };
  const holds = (codex: CodexReading[], more: Partial<WorkerReadings> = {}) => holdsOf({ workers: [running!], launches: [] }, { ...readings(codex), ...more }, []).length;
  expect(holds([reading])).toBe(0);
  expect(holds([reading], { messageNow: () => null })).toBe(1);
  expect(holds([reading], { messageNow: () => "observed later" })).toBe(1);
  const replaced = structuredClone(running!.handle);
  replaced.reservation.launchKey = "earlier";
  expect(holds([{ ...reading, ref: { ...reading.ref, handle: replaced } }])).toBe(1);
  expect(holds([])).toBe(1);
});

test("a closed launch holds only while its worker is seen running, and a damaged fact frees nothing", () => {
  const fact = (session: string, title: string) => {
    const [spec, , id] = title.split(" ");
    return { file: "f", fact: { schemaVersion: 1, launchKey: "k", target: { kind: "execute", spec: spec!, id: id! }, run: "run.md", cwd: "/x",
      source: { runtime: "codex", key: "k" }, session, backgroundId: session, at: "2026-12-21T10:00:00Z" } } satisfies ReleasedLaunch;
  };
  const rows = launches.slice(2, 4);
  const held = (released: ReleasedLaunch[]) => holdsOf({ workers: [], launches: rows }, readings(), released).map(hold => hold.target.spec);
  expect(held([{ file: "damaged" }])).toEqual(["invoices", "payouts"]);
  expect(held([fact(OLD_THREAD, "invoices execute 4"), fact(ROW_ONLY_RUNNING, "payouts execute 2")])).toEqual(["payouts"]);
});

test("a claim follows its session, and one from another computer is never judged", () => {
  const held = (status: "live" | "remote", sessionId: string) =>
    names(holdsOf({ workers: [], launches: [], claims: [heldClaim(status, { sessionId })] }, readings(), []));
  expect(held("live", ROW_ONLY_RUNNING + "-x")).toEqual([["claim", "alpha", "running"]]);
  expect(held("live", "b0000000-gone")).toEqual([]);
  expect(held("remote", "b0000000-gone")).toEqual([["claim", "alpha", "runs on another computer"]]);
});

test("an old Codex row that cannot be verified gives a next step with its thread", () => {
  const [hold] = holdsOf({ workers: [], launches: [launches[2]!] }, readings(), []);
  expect(describeHold(hold!)).toContain("open Codex thread " + OLD_THREAD);
  expect(describeHold(hold!)).not.toContain("Nothing to do");
});
