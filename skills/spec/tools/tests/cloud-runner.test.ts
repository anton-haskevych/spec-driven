import { expect, test } from "bun:test";
import { bookkeeping } from "../hub/change";
import { storeCloudTips } from "../sync/cloud-tips";
import { workerTurn } from "../commands/crew/worker-turn";
import { seedRecord } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, task } from "./record-factories";
import { inCloud } from "./cloud-in-hub";
import { valueOf } from "./hub-fixture";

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
