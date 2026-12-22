import { dispatchLegacy } from "../runtime/legacy-writer";
import { withCrewLease } from "../workspaces/coordination";
import { launchScope } from "../crew/pickup-scope";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { prCommand } from "../commands/pr";
import { PR_WAIT_USAGE, prWait } from "../commands/pr/wait";
import { gitAt, stateDir } from "../core/git";
import type { RunResult } from "../core/run";
import { appendEvent, readEvents } from "../pr/babysit/log";
import type { Bucket, PrView } from "../pr/checks/types";
import { fakeClock } from "./fake-clock";
import { createTree, type Tree } from "./tree";
import { check, ghPrViewJson, prView } from "./pr-factories";
import { gitStub, routeGh, sequencedRunner } from "./stub-runner";

const START = Date.parse("2026-10-10T21:00:00Z");
const BRANCH = "feat/billing-pr-a";

describe("pr wait", () => {
  const head = "c".repeat(40);
  let tree: Tree;
  let checkout: ReturnType<typeof gitStub>;
  beforeEach(() => {
    tree = createTree("spec-pr-wait-");
    checkout = gitStub({ commonDir: join(tree.root, ".git"), branch: BRANCH, head });
  });
  afterEach(() => tree.cleanup());

  function waitWith(views: Array<Partial<PrView>>, args: string[] = ["921"], runs: object[][] = [[]]) {
    const reply = (view: Partial<PrView>): Partial<RunResult> => ({ stdout: ghPrViewJson({ number: 921, headRefOid: head, headRefName: BRANCH, ...view }) });
    const gh = sequencedRunner([
      [["gh", "pr", "view"], views.map(reply)],
      [["gh", "run", "list", "--commit"], runs.map((rows) => ({ stdout: JSON.stringify(rows) }))],
    ]);
    const clock = fakeClock(START);
    const run = () => prWait(tree.root, args, { runner: routeGh(gh, checkout), clock });
    return { gh, clock, run };
  }

  const events = () => {
    const dir = stateDir(gitAt(tree.root, checkout), "babysit");
    return dir.ok ? readEvents(dir.value, 921).events : [];
  };

  const running = check({ name: "E2E Tests", bucket: "running", startedAt: "2026-10-10T20:59:00Z" });

  test.each([false, true])("a paused babysitter leaves launch admission open and rechecks assignment (changed %s)", async changed => {
    const { clock, run } = waitWith([{ checks: [running] }, { checks: [running] }, { checks: [check()] }]);
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    clock.sleep = async () => { paused.resolve(); await resume.promise; };
    let valid = true;
    const pending = dispatchLegacy(tree.root, ["pr", "wait", "921"], checkout, async () => run(), { refusal: () => { if (!valid) throw Error("checkout changed"); } });
    await Promise.race([paused.promise, pending]);
    const common = join(tree.root, ".git");
    const launch = await withCrewLease(tree.root, checkout, async verify => verify(),
      launchScope(common, { kind: "execute", spec: "other", id: "1" }));
    expect(events().map(e => e.event)).toEqual(["waiting"]);
    valid = !changed;
    resume.resolve();
    if (changed) await expect(pending).rejects.toThrow("checkout changed");
    else expect(await pending).toContain("green");
    expect(events().map(e => e.event)).toEqual(changed ? ["waiting"] : ["waiting", "green"]);
    expect(launch.ok).toBeTrue();
  });

  test("pending → green: one line, and the log holds waiting then green", async () => {
    const { gh, run } = waitWith([{ checks: [running] }, { checks: [running] }, { checks: [running] }, { checks: [check({ name: "E2E Tests" })] }]);
    expect(await run()).toBe("PR #921: green · 1 passed");
    expect(events().map((event) => [event.event, event.detail])).toEqual([["waiting", "1 checks · for ccccccc"], ["green", "1 passed"]]);
    expect(gh.calls.every((argv) => argv.includes("--json"))).toBe(true);
  });

  test("pending → red names the failure", async () => {
    const failed = check({ name: "E2E Tests", bucket: "fail", startedAt: "2026-10-10T21:00:00Z", completedAt: "2026-10-10T21:09:03Z" });
    expect(await waitWith([{ checks: [running] }, { checks: [running] }, { checks: [failed] }]).run()).toBe("PR #921: red · E2E Tests failed (9m03s)");
  });

  test("a queued re-run beside the old failure keeps waiting to the timeout, naming it", async () => {
    const dir = stateDir(gitAt(tree.root, checkout), "babysit");
    if (dir.ok) appendEvent(dir.value, 921, { at: "2026-10-10T20:58:00Z", event: "rerun", detail: "Backend Tests · attempt 2 of 3" });
    const oldFailure = check({ name: "Backend Tests", bucket: "fail", completedAt: "2026-10-10T20:50:00Z" });
    const { clock, run } = waitWith([{ checks: [check(), oldFailure] }], ["921", "--timeout", "5m"]);
    expect(await run()).toBe("PR #921: timeout · after 5m · queued: Backend Tests (re-run not started)");
    expect(clock.now() - START).toBe(300_000);
  });

  test("a re-run whose checks GitHub took off the PR is not green until they are back and pass", async () => {
    const otherWorkflow = [check({ name: "E2E Tests" }), check({ name: "Stripe e2e accounts", bucket: "skipping" })];
    const shard = (bucket: Bucket) => check({ name: "Backend Tests (1/4)", bucket, link: "https://github.com/acme/app/actions/runs/3788/job/9921" });
    const views = [otherWorkflow, otherWorkflow, [...otherWorkflow, shard("running")], [...otherWorkflow, shard("pass")]];
    const ciRun = (status: string, conclusion: string) => [{ databaseId: 3788, status, conclusion }];
    const { run } = waitWith(views.map((checks) => ({ checks })), ["921"], [ciRun("queued", ""), ciRun("completed", "success")]);
    expect(await run()).toBe("PR #921: green · 2 passed · 1 skipped");
    expect(events().map((event) => event.event)).toEqual(["waiting", "green"]);
  });

  test("no rows on the head, poll after poll, settles none after the grace", async () => {
    const { clock, run } = waitWith([{ checks: [] }]);
    expect(await run()).toBe("PR #921: none · no checks on ccccccc after 3m");
    expect(clock.now() - START).toBe(180_000);
  });

  test("merged mid-wait reports the merge commit", async () => {
    expect(await waitWith([{ checks: [running] }, { state: "MERGED", mergeCommit: "9b0c1d2e3f4a" }]).run()).toBe("PR #921: merged · 9b0c1d2");
    expect(events().at(-1)).toMatchObject({ event: "merged", detail: "9b0c1d2" });
  });

  test("in the PR's tree, --sha defaults to HEAD: a lagging GitHub head keeps it waiting", async () => {
    const green = { checks: [check()] };
    const { gh, run } = waitWith([{ ...green, headRefOid: "d".repeat(40) }, { ...green, headRefOid: "d".repeat(40) }, { ...green, headRefOid: head }]);
    expect(await run()).toBe("PR #921: green · 1 passed");
    expect(gh.calls.filter((argv) => argv[1] === "pr")).toHaveLength(3);
  });

  test("in another branch's tree there is no --sha default", async () => {
    checkout = gitStub({ commonDir: join(tree.root, ".git"), branch: "elsewhere", head });
    expect(await waitWith([{ checks: [check()], headRefOid: "d".repeat(40) }]).run()).toBe("PR #921: green · 1 passed");
  });

  test("a failed gh read never settles; the timeout says why", async () => {
    const gh = sequencedRunner([[["gh", "pr", "view"], [{ stdout: JSON.stringify(prView({ number: 921 })) }, { code: 1, stderr: "timed out after 10000 ms" }]]]);
    expect(await prWait(tree.root, ["921", "--timeout", "1m"], { runner: routeGh(gh, checkout), clock: fakeClock(START) })).toBe("PR #921: timeout · after 1m · gh: timed out after 10000 ms");
  });

  test("bad flags are refused with the usage or the reason", async () => {
    expect(await prWait("/nowhere", ["--bogus"])).toBe(`usage: ${PR_WAIT_USAGE}`);
    expect(await prWait("/nowhere", ["--timeout", "soon"])).toBe("pr wait: --timeout and --interval take a duration like 25m, 30s or 1h");
    expect(await prWait("/nowhere", ["--since", "yesterday"])).toBe("pr wait: --since yesterday is not a date");
    expect(await prCommand("/nowhere", ["wait", "1", "2", "3"])).toBe(`usage: ${PR_WAIT_USAGE}`);
  });
});
