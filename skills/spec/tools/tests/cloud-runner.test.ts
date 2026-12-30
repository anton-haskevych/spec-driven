import { expect, test } from "bun:test";
import { bookkeeping } from "../hub/change";
import { storeCloudTips } from "../sync/cloud-tips";
import { workerTurn } from "../commands/crew/worker-turn";
import { seedRecord } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, task } from "./record-factories";
import { inCloud } from "./cloud-in-hub";
import { valueOf } from "./hub-fixture";
import type { Worker } from "../crew/rules/crews";

async function setup(moved = false) {
  const f = await inCloud({ carried: "c0" }, "\x1ec1\x1fDone\x1fChecks passed\x1fSpec-Task: 1.1\x1fSpec-State: done");
  seedRecord(f.record, { "cards/0/c1.json": cardDoc({ id: "c1", coveredBy: ["alpha"] }), ...joinedDocs("alpha", [phaseDoc({ pr: "A", tasks: [task({ done: true })] }), phaseDoc({ id: "2", pr: "A" })]) });
  const release = Promise.withResolvers<void>(), started = Promise.withResolvers<void>();
  const { deps, crews } = f, first = f.row();
  const slow = { ...first, id: "slow", title: "other lane", target: "3", cwd: f.root, session: "cloud-22222222",
    branch: "feat/alpha-pr-c", cloud: { ...first.cloud!, branch: "cloud/slow" } };
  f.add({ workers: [slow] });
  const lease = valueOf(bookkeeping.takeLease(crews.hub, "sync", "test", f.now(), 1000))!;
  valueOf(storeCloudTips(crews.hub, crews.project, [first, slow].map(w => ({ branch: w.cloud!.branch, tip: "c1" })), f.now(), lease));
  valueOf(bookkeeping.giveBackLease(crews.hub, lease));
  const launches: string[] = [], delivered: string[] = [];
  const counts = { fetches: 0, stalled: false, deletes: 0, histories: 0 };
  const git = deps.runner.run;
  deps.runner.run = (args, opts) => {
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    if (args[1] === "fetch" && args.at(-1)?.includes(first.branch!)) counts.fetches++;
    if (args[1] === "log" && args.includes("c0..c1")) counts.histories++;
    if (args[1] === "remote" && args.includes("--push")) return ok("/origin");
    if (args[1] === "ls-remote" && args.at(-1) === "refs/heads/" + first.branch) return ok((moved ? "c2" : "c1") + "\trefs/heads/" + first.branch);
    if (args[1] === "rev-parse" && args.at(-1) === "HEAD") return ok("c1");
    if (args[1] === "rev-parse" && args.at(-1) === "MERGE_HEAD") return { ...ok(), code: 1 };
    if (args[1] === "push" && args.includes(":refs/heads/" + first.cloud!.branch)) counts.deletes++;
    if (args[1] === "symbolic-ref" && args.at(-1) === "HEAD") return ok(first.branch);
    if (args[1] === "fetch" || args[1] === "merge") return ok();
    if (args[1] === "rev-list" && args.includes("--left-right")) return ok("0\t0");
    if (args[1] === "rev-parse" && args.at(-1)?.includes(first.branch!)) return ok("c1");
    if (args.includes("merge-base") && args.includes("c1")) return ok();
    if (args[1] === "push") return ok("-\t:refs/heads/" + first.cloud!.branch + "\t[deleted]");
    const answer = git(args, opts);
    if (args[1] === "--bg") { launches.push(args[args.indexOf("-n") + 1]!); started.resolve(); }
    return answer;
  };
  deps.carryRunner = { async run(args) {
    const worker = args.includes(slow.id) ? slow : first;
    if (worker === slow) {
      counts.stalled = true;
      await release.promise;
      counts.stalled = false;
      return { code: 0, stdout: JSON.stringify({ kind: "busy" }), stderr: "" };
    }
    const result = await workerTurn(f.root, crews, deps, args.slice(3)).catch(error => { started.reject(error); });
    if (result?.ran.kind !== "finished") { started.reject(Error(f.told.join() || JSON.stringify(result?.ran))); throw Error("delivery failed"); }
    delivered.push(worker.id);
    f.state.done.push("1");
    f.git.merged = true;
    return { code: 0, stdout: JSON.stringify({ kind: result.ran.kind }), stderr: "" };
  } };
  return { f, release, started, first, delivered, launches, counts };
}

test("crewPass admits the next phase before a different delivery runner returns", async () => {
  const { f, release, started, first, delivered, launches, counts } = await setup();
  const pass = f.pass();
  try {
    const answer = await Promise.race([pass, started.promise]);
    if (answer) throw Error(JSON.stringify(answer));
    expect(counts).toMatchObject({ stalled: true, deletes: 1, fetches: 1 });
    expect(counts.histories).toBeLessThanOrEqual(2);
    expect(f.row().cloud).toMatchObject({ delivered: "c1", swept: true });
    expect(delivered).toEqual([first.id]);
    expect(launches).toEqual(["alpha execute 2"]);
  } finally {
    release.resolve();
    await pass;
    f.cleanup();
  }
  expect(delivered).toEqual([first.id]);
  expect(launches).toHaveLength(1);
});

test("a different remote head requires a fresh landing check", async () => {
  const { f, release, counts } = await setup(true);
  release.resolve();
  try {
    await f.pass();
    expect(counts.fetches).toBe(2);
  } finally { f.cleanup(); }
});

// Phase 2 is free, and somebody whose session is gone still keeps others out of its folder. The other delivery goes on until
// the start of phase 2 went through or came to nothing.
async function besideGone(gone: Pick<Worker, "kind" | "target" | "title" | "state"> & Partial<Worker>) {
  const { f, release, launches } = await setup(), { store } = f.crews, { change } = store;
  const worker: Worker = { id: "gone", project: f.crews.project, run: f.runs()[0]!.id, host: "claude", spec: "alpha", madeAt: 1, sentAt: 1, claimedAt: 1,
    session: "a57a1111-1234-4567-8912-123456789abc", cwd: f.lane, ...gone };
  let isThere = false;
  store.change = (edit) => {
    const result = change(edit), rows = f.workers();
    // Two can't be in the folder, so it comes when the delivered phase leaves.
    if (!isThere && f.row().state === "ended") {
      isThere = true;
      f.add({ workers: [worker] });
    }
    if (rows.some(({ id, target, state }) => id !== worker.id && target === "2" && (state === "started" || state === "withdrawn"))) release.resolve();
    return result;
  };
  return { f, launches };
}

const LEFT = { state: "ended", leftAt: 1, leftWhy: "not running (process gone)", closing: {}, astray: true } as const;
test.each([
  ["its last worker was resumed and is over again", { kind: "execute", target: "2", title: "alpha execute 2", ...LEFT }],
  ["a babysitter ended there and nobody noticed", { kind: "babysit", target: "A", title: "alpha babysit A", state: "started" }],
] as const)("a background tick starts the next phase after the first delivery: %s", async (_, gone) => {
  const { f, launches } = await besideGone(gone);
  try {
    await f.pass();
    expect(launches).toEqual(["alpha execute 2"]);
    expect(f.workers().filter(({ state }) => state === "withdrawn")).toEqual([]);
  } finally { f.cleanup(); }
});

test("a session that could not be removed during the first delivery is still named at the end of the tick", async () => {
  const { f } = await besideGone({ kind: "babysit", target: "A", title: "alpha babysit A", state: "started", session: "51773111" }), { run } = f.deps.runner;
  f.jobs.set("51773111", { sessionId: "51773111-1234-4567-8912-123456789abc", settled: true, createdAt: new Date(f.now()).toISOString(), updatedAt: new Date(f.now()).toISOString(), name: "alpha babysit A", cwd: f.lane });
  f.deps.runner.run = (args, opts) => args[0] === "claude" && args[1] === "rm" ? { code: 1, stdout: "", stderr: "busy" } : run(args, opts);
  try {
    expect(await f.tick()).toMatch(/alpha babysit A .*its session is still listed/);
  } finally { f.cleanup(); }
});
