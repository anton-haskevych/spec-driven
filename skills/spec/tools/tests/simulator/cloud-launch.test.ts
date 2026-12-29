import { expect, test } from "bun:test";
import { nameOf } from "../../crew/rules/crews";
import { ALPHA, BETA, story } from "./story";

// The overseer asks for one worker in Claude's cloud, and its launch or its answer gets lost.

// Phase 1 of alpha. The launch goes on until it is about to make this call.
async function launching(until: RegExp) {
  const it = story(), job = await it.launchInCloud(ALPHA, 0), at = await it.until(until);
  const row = () => it.store.read().workers.find(({ cloud }) => cloud)!;
  return { ...it, ...at, job, row, isClaimed: () => it.store.read().claims.some(({ session }) => session === row().session), itself: () => it.hosts.sessions.find(({ host }) => host === "claude-cloud") };
}

test("a cloud launch takes the claim and makes the branch before anybody starts, and takes no slot", async () => {
  const it = await launching(/^start .* in the cloud$/);
  expect(it.row()).toMatchObject({ state: "starting", launch: { head: "c0ffee" }, cloud: { base: "c0ffee" }, claimedAt: it.now() });
  expect([it.isClaimed(), it.cloud.branches.get(it.row().cloud!.branch), it.row().slot]).toEqual([true, "c0ffee", undefined]);
  await it.finish();
  expect(it.row()).toMatchObject({ state: "started", cloud: { session: "session_01Claude" } });
});

test("a start whose answer was lost keeps its phase and its claim over a night asleep, until a new look at origin finds its push", async () => {
  const it = await launching(/^start .* in the cloud$/);
  await it.goesOn("answer lost");
  await it.tick(ALPHA);
  it.cloud.act(it.itself()!, "one task");
  await it.wait(8 * 3600);
  await it.tick(ALPHA);
  expect([it.rows("1"), it.isClaimed()]).toEqual([["uncertain"], true]);
  await it.tick(ALPHA);
  expect(it.row()).toMatchObject({ state: "started", cloud: { session: "session_01Claude" } });
  await it.tick(ALPHA);
  expect(it.cloud.ticks()).toMatchObject([{ task: "1.1" }]);
});

test("a start that never came is closed once a look at origin after 15 minutes found nothing: its phase waits for a choice, and what it pushes later goes nowhere", async () => {
  const it = await launching(/^start .* in the cloud$/);
  await it.goesOn("answer lost");
  await it.wait(14 * 60);
  await it.tick(ALPHA);
  await it.tick(BETA);
  await it.tick(ALPHA);
  expect([it.rows("1"), it.isClaimed()]).toEqual([["uncertain"], true]);
  await it.wait(2 * 60);
  await it.tick(BETA);
  await it.tick(ALPHA);
  expect([it.rows("1"), it.isClaimed(), it.row().leftWhy]).toEqual([["withdrawn"], false, expect.stringContaining("within 15 minutes")]);
  // The crew has all its workers by then. One of them finishes.
  await it.happens({ what: "session", which: it.hosts.sessions.filter(it.hosts.alive).findIndex(({ title }) => title === "alpha execute 2"), does: "finishes" });
  await it.tick(ALPHA);
  expect(it.rows("1")).toEqual(["withdrawn"]);
  it.cloud.act(it.itself()!, "finishes");
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect(it.cloud.ticks()).toEqual([]);
  expect(it.cloud.branches.get("feat/alpha-A")).toBe("c0ffee");
});

test("a launch that dies at any step before the start gives the phase, the claim and the branch back", async () => {
  for (const step of [/^place/, /^read the board again/, /^claim/, /^publish/, /^make/, /^start/]) {
    const it = await launching(step);
    it.dies();
    // Its last look at the branch comes before it is known to be gone.
    await it.tick(ALPHA);
    await it.tick(ALPHA);
    expect([it.rows("1"), it.isClaimed(), it.cloud.branches.has(it.row().cloud!.branch)], String(step)).toEqual([["withdrawn"], false, false]);
  }
});

test("somebody takes the phase while its folder is made: nothing is claimed or started", async () => {
  const it = await launching(/^read the board again/);
  const tab = { id: "tab9", cwd: "/own/tab9", turns: 1 };
  it.claimFor(tab, it.plan[0]!);
  await it.finish();
  expect(it.row()).toMatchObject({ state: "withdrawn", leftWhy: `${nameOf(it.row())} is not free any more` });
  expect(it.store.read().claims.map(({ session }) => session)).toEqual(["tab9"]);
});

test("a new parked commit after a disconnected approval reaches the crew without releasing the claim", async () => {
  const it = await launching(/^start .* in the cloud$/);
  await it.finish();
  it.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w =>
    w.id === it.row().id ? { ...w, cloud: { ...w.cloud!, waitingFor: "approval" } } : w) } }));
  await it.wait(90 * 60);
  await it.tick(ALPHA);
  expect(it.row().cloud?.waitingFor).toBe("approval");
  it.cloud.act(it.itself()!, "asks");
  await it.tick(ALPHA);
  expect(it.cloud.questions.open()).toHaveLength(1);
  expect(it.row().cloud?.waitingFor).toBeUndefined();
  expect(it.isClaimed()).toBeTrue();
});

test("provider approval holds the launch past arrival until resolution and a fresh push", async () => {
  const it = await launching(/^start .* in the cloud$/);
  await it.goesOn("answer lost");
  const setWait = (waitingFor?: string) => it.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w =>
    w.id === it.row().id ? { ...w, cloud: { ...w.cloud!, session: "session_01Claude", waitingFor, resolvedAt: waitingFor ? undefined : it.now() } } : w) } }));
  setWait("approval");
  await it.wait(60 * 60);
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect([it.rows("1"), it.isClaimed()]).toEqual([["uncertain"], true]);
  setWait();
  await it.tick(ALPHA);
  expect(it.rows("1")).toEqual(["uncertain"]);
  it.cloud.act(it.itself()!, "one task");
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect(it.row()).toMatchObject({ state: "started", cloud: { session: "session_01Claude" } });
});

test("a second crew recovers a dead sender but a changed branch keeps the original refill waiting", async () => {
  const it = story();
  it.editRun(ALPHA, run => ({ ok: true, value: { ...run, workers: 0, cloudRefill: { host: "claude", home: "/first", limit: "uncapped" } } }));
  await it.happens({ what: "tick", crew: ALPHA });
  const at = await it.until(/^start .* in the cloud$/);
  const first = it.store.read().workers.find(w => w.cloud)!;
  expect(first).toMatchObject({ state: "starting", cloud: { base: "c0ffee", filled: true } });
  at.dies();
  await it.tick(BETA);
  const branch = first.cloud!.branch;
  it.cloud.branches.set(branch, "someone else's work");
  await it.tick(ALPHA);
  expect(it.cloud.branches.get(branch)).toBe("someone else's work");
  expect(it.rows(first.target)).toEqual(["withdrawn"]);
  it.cloud.branches.delete(branch);
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect(it.rows(first.target)).toEqual(["withdrawn", "started"]);
  expect(it.running().filter(title => title === first.title)).toEqual([first.title]);
});
