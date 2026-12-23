import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { claimFile } from "../claims/store";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore, type CrewDeps } from "../crew/deps";
import type { LandedWork } from "../crew/landed-work";
import { readReleased, writeReleased } from "../crew/launch-released";
import { readReservations } from "../crew/machine-participants";
import { attemptFile } from "../crew/pickup-evidence";
import { reservationOf } from "../crew/reservations-document";
import { beginRetirement, consumePickup, interruptedRetirement, stoodDownRows } from "../crew/retirement";
import { newRunFile, parseRunFile, withLaunched } from "../crew/run-state";
import { startIndependent } from "../crew/independent";
import { settlementOf } from "../crew/settle-launch";
import { snapshotOf, type ClaudeJob, type ClaudeProcess } from "../runtime/claude/snapshot";
import { LOCAL_CODEX } from "../runtime/sessions";
import type { Liveness } from "../runtime/liveness";
import { readyRow } from "./board-factories";
import { claudeHostOf, claudeIn, fastCrewDeps, noCodex } from "./crew-fake-deps";
import { crewTree, env, OWN, tickPorts } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { liveSession, phaseEdges, phaseState } from "./factories";
import { task } from "./record-factories";
import { specLayout } from "../pr/groups";
import { publishedBranch, type CannedRuns } from "./stub-runner";
import type { Tree } from "./tree";

const START = "a".repeat(40), TICKED = "b".repeat(40), FIX = "c".repeat(40), SHARED = "d".repeat(40);
const SENT = "2026-10-01T00:00:00Z";
const session = (id: string) => id + "-1234-4567-8912-123456789abc";

let tree: Tree | undefined;
afterEach(() => { tree?.cleanup(); });

const ended: Liveness = { kind: "ended", proof: "process-gone" };
const unfinished: LandedWork = { kind: "unfinished", missing: "tasks" };

test("only an ended worker is closed, and only unfinished work is offered again", () => {
  const work: LandedWork[] = [{ kind: "landed" }, unfinished, { kind: "unknown", reason: "origin" }];
  for (const liveness of [{ kind: "running" }, { kind: "unknown", reason: "unread" }] as Liveness[])
    expect(work.map(landed => settlementOf(liveness, landed))).toEqual(work.map(() => ({ kind: "leave" })));
  expect(work.map(landed => settlementOf(ended, landed))).toEqual([
    { kind: "close", again: false }, { kind: "close", again: true }, { kind: "close", again: false }]);
  expect(settlementOf(ended, unfinished, true)).toEqual({ kind: "close", again: false });
});

const onShared = (commit: string, code: number): CannedRuns[number] =>
  [["git", "--no-replace-objects", "merge-base", "--is-ancestor", commit, SHARED], { code }];

// Lane A holds phase 1, lane B holds phase 2. Phase 3 on lane C needs phase 1. Both workers were started for real
// and crashed: their job files still say "working".
async function crashedCrew({ done = false, merged = false }: { done?: boolean; merged?: boolean } = {}) {
  const fixture = tree = crewTree();
  const root = realpathSync(fixture.root);
  const common = join(root, ".git");
  const processes: ClaudeProcess[] = [{ sessionId: OWN, state: "live" }];
  const jobs = new Map(["dead0001", "dead0002"].map(id => [id, { sessionId: session(id), settled: false, updatedAt: SENT } as ClaudeJob]));
  const answers: CannedRuns = [...publishedBranch("feat/alpha", SHARED), onShared(TICKED, 0), onShared(FIX, merged ? 0 : 1),
    [["git", "--no-replace-objects", "rev-list", "--first-parent", "--no-merges", FIX, "^" + SHARED], { stdout: FIX }],
    [["git", "rev-list", "--count", "--first-parent", "--no-merges", START + ".." + FIX], { stdout: "2" }],
    [["git", "rev-parse", "HEAD"], { stdout: FIX }], [["git", "remote", "get-url", "origin"], { code: 2 }],
    ...["a", "b"].map(lane => [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/alpha-pr-" + lane + "^{commit}"], { code: 1 }] as const)];
  const deps: CrewDeps = fastCrewDeps(root, { env, gitAnswers: answers, hosts: { claude: claudeHostOf(() => snapshotOf({ jobs, processes }, deps.now())), codex: noCodex },
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
  const store = unwrap(runFileStore(root, deps.runner, "alpha"));
  store.write(newRunFile({ spec: "alpha", runner: "spec-tests", started: "then", overseer: OWN, caps: { workers: 3, babysitters: 1 } }));
  const rows = [];
  for (const [id, phase] of [["dead0001", "1"], ["dead0002", "2"]] as const) {
    const cwd = join(root, "lane-" + phase);
    mkdirSync(cwd);
    const attempt = unwrap(await admitBackground(store, deps, store.read()!, { kind: "execute", spec: "alpha", id: phase }));
    expect(await attempt.bind(cwd, { branch: "feat/alpha-pr-" + phase, head: START, hold: false })).toMatchObject({ ok: true });
    expect(await attempt.receipt(id)).toBeTrue();
    rows.push({ id, title: "alpha execute " + phase, at: SENT });
  }
  store.write(withLaunched(store.read()!, rows));
  const phases = [phaseState({ id: "1", done, edges: phaseEdges({ declared: true, pr: "A" }) }),
    phaseState({ id: "2", edges: phaseEdges({ declared: true, pr: "B" }) }),
    phaseState({ id: "3", edges: phaseEdges({ declared: true, pr: "C", needs: ["1"] }) })];
  const state = { spec: { name: "alpha", dir: "/specs/alpha" }, hasProgress: true, phases };
  const ready = done ? [readyRow({ spec: "alpha", phase: "3" })] : [];
  const { fake, calls } = tickPorts({ states: new Map([["alpha", state]]), layouts: new Map([["alpha", specLayout(state, { cutFrom: "main", shipAlone: [] })]]),
    phaseTasks: (_, phase) => phase === "1" ? [task({ id: "1.1", done, evidence: TICKED + " on origin/feat/alpha-pr-1" })] : undefined,
    ready }, []);
  const claim = (phase: string, id: string) => {
    const file = claimFile(join(common, "spec-board/claims"), "alpha", phase);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ spec: "alpha", phase, sessionId: session(id), workspace: join(root, "lane-" + phase),
      branch: "feat/alpha-pr-" + phase, claimedAt: SENT }));
    return file;
  };
  const targets = () => readReservations(common)!.map(row => "reservation" in row && row.reservation.target.id);
  const tick = (...args: string[]) => crewTick(root, ["--spec", "alpha", ...args], deps, fake);
  return { root, common, deps, store, jobs, processes, claim, targets, tick, calls, fake, offer: (row: ReturnType<typeof readyRow>) => { ready.push(row); }, run: () => parseRunFile(store.read()!) };
}

describe("a normal tick", () => {
  test("closes a crashed worker with an offline claim, and one refusal beside it adds one line", async () => {
    const f = await crashedCrew();
    const claim = f.claim("1", "dead0001");
    const foreign = f.claim("2", "dead0002");
    writeFileSync(foreign, readFileSync(foreign, "utf8").replace("lane-2", "elsewhere"));
    const report = await f.tick();
    expect(existsSync(claim)).toBeFalse();
    expect(f.targets()).toEqual(["2"]);
    expect(f.run().launched.map(row => row.id)).toEqual(["dead0002"]);
    expect(report).toContain("Ready again: alpha execute 1 · worker not running (no job or process left)");
    expect(report.match(/^Waiting: alpha execute 2/gm)).toHaveLength(1);
    expect(f.store.read()).not.toContain("Closing worker");
    expect(f.store.read()).toContain("## Continue phase\nalpha execute 1\n");
  });

  test("does not restart a phase whose worker was told to stop before it claimed it", async () => {
    const f = await crashedCrew();
    const { listNow } = f.deps.hosts.claude;
    f.deps.hosts.claude = claudeIn(() => f.deps, () => { const { of, ...rest } = listNow!(); return { ...rest, of: id => ({ ...of(id), followedUp: true }) }; });
    f.offer(readyRow({ spec: "alpha", phase: "1" }));
    expect(await f.tick()).toContain("not offered again. To start it: crew launch execute alpha 1");
    await f.tick();
    expect(f.calls.launched).not.toContain("alpha 1");
    const row = { id: "n1", title: "alpha execute 1", at: SENT };
    expect(stoodDownRows(f.store.read()!, { spec: "alpha", phase: "1" })).toHaveLength(1);
    // A targeted launch is the way back, and it uses the row up.
    f.store.write(consumePickup(f.store.read()!, [row]));
    await f.tick();
    expect(f.calls.launched).toContain("alpha 1");
  });

  test.each(["blocked", "working"])("closes an idle worker that handed off, and stops its job, although Claude calls it %s", async state => {
    const f = await crashedCrew();
    for (const id of ["dead0001", "dead0002"]) {
      const phase = id.at(-1);
      f.jobs.set(id, { sessionId: session(id), name: "alpha execute " + phase, cwd: join(f.root, "lane-" + phase), settled: false, ...(state === "blocked" && { asking: true }), updatedAt: SENT });
      f.processes.push({ sessionId: session(id), jobId: id, state: "idle" });
    }
    const [first] = readReservations(f.common)!;
    const receipt = attemptFile(reservationOf(first!)) + ".claim";
    mkdirSync(dirname(receipt), { recursive: true });
    writeFileSync(receipt, "receipt");
    const claim = f.claim("1", "dead0001");
    const asked = async (phase: string) => (await f.tick("--no-launch")).includes('Hand off now → SendMessage "alpha execute ' + phase);
    expect(await asked("1"), "it still holds its claim").toBeTrue();
    expect(f.targets()).toEqual(["1", "2"]);
    unlinkSync(claim);
    const report = await f.tick("--no-launch");
    expect(report).toContain("Ready again: alpha execute 1 · worker not running (handed off and idle)");
    // The other one never took its claim, so it is not done.
    expect(await asked("2")).toBeTrue();
    expect(f.targets()).toEqual(["2"]);
    expect(f.calls.stopped).toEqual(["dead0001"]);
  });

  test("closes a worker whose job was deleted, and leaves one that is still running", async () => {
    const f = await crashedCrew();
    f.jobs.delete("dead0001");
    f.processes.push({ sessionId: session("dead0002"), jobId: "dead0002", state: "live" });
    await f.tick();
    expect(f.targets()).toEqual(["2"]);
  });

  test("a fix that is only on the lane keeps the dependent waiting until it is merged back", async () => {
    const f = await crashedCrew({ done: true });
    const report = await f.tick();
    expect(f.calls.launched).toContain("alpha 1");
    expect(f.calls.launched).not.toContain("alpha 3");
    expect(report).toContain("The next worker runs merge-back");
    const facts = readReleased(f.common).map(({ fact }) => fact);
    expect(facts.find(fact => fact?.target.id === "1")).toMatchObject({ endHead: FIX, ownCommits: 2 });
    // The reservation is gone now, so only the commits can hold the dependent back.
    f.calls.launched.length = 0;
    await f.tick();
    expect(f.calls.launched).not.toContain("alpha 3");
  });

  test("work that is on the shared branch closes for good and lets the dependent start", async () => {
    const f = await crashedCrew({ done: true, merged: true });
    const report = await f.tick();
    expect(report).toContain("Settled: alpha execute 1");
    expect(f.calls.launched).toContain("alpha 3");
    expect(f.store.read()).not.toContain("alpha execute 1\n");
  });
});

describe("an ordinary session that ended", () => {
  const alone = "beef0001", other = "beef0002";
  async function ownClaim() {
    const f = await crashedCrew();
    f.processes.push({ sessionId: session(alone), state: "live" });
    const cwd = join(f.root, "lane-3");
    mkdirSync(cwd);
    const take = (id: string) => startIndependent(cwd, { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: session(id) } }, "alpha", "3", true);
    expect(await take(alone)).toMatchObject({ ok: true });
    const end = () => { f.processes.splice(f.processes.findIndex(p => p.sessionId === session(alone)), 1); };
    return { ...f, take, end, claimed: f.claim("3", alone) };
  }

  test("loses its reservation and its claim on the next tick, and keeps them while it runs", async () => {
    const f = await ownClaim();
    await f.tick("--no-launch");
    expect(existsSync(f.claimed)).toBeTrue();
    expect(f.targets()).toEqual(["3"]);
    f.end();
    expect(await f.tick("--no-launch")).toContain("Settled: alpha execute 3 · its session is not running");
    expect(existsSync(f.claimed)).toBeFalse();
    expect(f.targets()).toEqual([]);
    expect(readReleased(f.common).some(({ fact }) => fact?.target.id === "3")).toBeFalse();
  });

  test("loses a claim that has no reservation at all", async () => {
    const f = await crashedCrew();
    const [dead, live] = [f.claim("3", alone), f.claim("4", other)];
    f.processes.push({ sessionId: session(other), state: "live" });
    await f.tick("--no-launch");
    expect([dead, live].map(existsSync)).toEqual([false, true]);
  });

  test("gives its reservation to the next session that takes the phase, which still sees whose claim it was", async () => {
    const f = await ownClaim();
    f.processes.push({ sessionId: session(other), state: "live" });
    expect(await f.take(other)).toMatchObject({ ok: false });
    f.end();
    expect(await f.take(other)).toMatchObject({ ok: true });
    expect(existsSync(f.claimed)).toBeTrue();
  });
});

describe("a run beside this one", () => {
  // The same two dead workers, now seen by the whole-board crew's tick.
  async function boardTick(overseer: string, sessions = [liveSession({ sessionId: OWN })]) {
    const f = await crashedCrew();
    f.store.write(f.store.read()!.replace("overseer: " + OWN, "overseer: " + overseer).replace(/\n---\n/, "\ngeneration-owner: " + OWN + "\n---\n"));
    unwrap(runFileStore(f.root, f.deps.runner)).write(newRunFile({ runner: "spec-tests", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
    const world = await f.fake.world();
    if (!world.ok) throw Error(world.reason);
    world.value.sessions = { ok: true, value: sessions };
    return { ...f, report: () => crewTick(f.root, ["--no-launch"], f.deps, { ...f.fake, world: async () => world }) };
  }

  test("is settled when nobody oversees it any more", async () => {
    const f = await boardTick("gone-overseer");
    const claim = f.claim("1", "dead0001");
    const report = await f.report();
    expect(report).toContain("Ready again: alpha execute 1");
    expect(report).toContain("2 closed out");
    expect(existsSync(claim)).toBeFalse();
    expect(f.targets()).toEqual([]);
    expect(f.run().launched).toEqual([]);
    expect(f.store.read()).toContain("## Continue phase\nalpha execute 1\nalpha execute 2\n");
    expect(await f.report()).toContain("0 closed out");
  });

  test("is left to an overseer that is still alive", async () => {
    const f = await boardTick("live-overseer", [liveSession({ sessionId: OWN }), liveSession({ sessionId: "live-overseer" })]);
    const before = f.store.read();
    expect(await f.report()).toContain("0 closed out");
    expect(f.targets()).toEqual(["1", "2"]);
    expect(f.store.read()).toBe(before);
  });
});

// A close that stopped after each of its steps. The next tick finishes it, and nobody else is touched.
test.each(["claim", "fact", "reservation"])("a stop after the %s is finished by the next tick", async step => {
  const f = await crashedCrew();
  f.processes.push({ sessionId: session("dead0002"), jobId: "dead0002", state: "live" });
  const file = join(f.common, "spec-board/crew/reservations.json");
  const before = { run: f.store.read()!, reservations: readFileSync(file, "utf8") };
  const worker = readReservations(f.common)![0]!;
  const outcome = { entry: f.run().launched[0]!, log: "closed by the journal", repeat: true };
  const journal = beginRetirement(before.run, worker, outcome);
  if (step !== "claim") {
    await f.tick();
    expect(f.targets()).toEqual(["2"]);
  }
  const facts = readReleased(f.common).length;
  if (step === "fact") writeFileSync(file, before.reservations);
  f.store.write(journal);
  await f.tick();
  expect(f.targets()).toEqual(["2"]);
  expect(f.run().launched.map(row => row.id)).toEqual(["dead0002"]);
  expect(f.store.read()).not.toContain("Closing worker");
  expect(f.store.read()).toContain("## Continue phase\nalpha execute 1\n");
  expect(readReleased(f.common)).toHaveLength(Math.max(1, facts));
});

test("a half-closed launch is finished on its own when another run started the same phase again", async () => {
  const f = await crashedCrew();
  const [old, other] = readReservations(f.common)!;
  const entry = f.run().launched[0]!;
  const journal = beginRetirement(f.store.read()!, old!, { entry, log: "closed", repeat: false });
  const again = structuredClone(other!);
  if (!("reservation" in again)) throw Error("not a Claude reservation");
  Object.assign(again.reservation, { target: { kind: "execute", spec: "alpha", id: "1" }, run: "run.md" });
  expect(parseRunFile(interruptedRetirement(journal, [again])).launched.map(row => row.id)).toEqual(["dead0002"]);
  // Its own reservation is still there, so nothing was closed yet.
  expect(parseRunFile(interruptedRetirement(journal, [old!, again])).launched).toHaveLength(2);
});

test("a dead babysitter closes with its claim, and its PR is left to the PR moment", async () => {
  const f = await crashedCrew();
  const cwd = join(f.root, "sitter");
  mkdirSync(cwd);
  const attempt = unwrap(await admitBackground(f.store, f.deps, f.store.read()!, { kind: "babysit", spec: "alpha", id: "C" }));
  expect(await attempt.bind(cwd, { branch: "feat/alpha-pr-c", head: START, hold: false })).toMatchObject({ ok: true });
  expect(await attempt.receipt("dead0003")).toBeTrue();
  f.jobs.set("dead0003", { sessionId: session("dead0003"), settled: false, updatedAt: SENT });
  f.store.write(withLaunched(f.store.read()!, [...f.run().launched, { id: "dead0003", title: "alpha babysit C", at: SENT }]));
  const claim = claimFile(join(f.common, "spec-board/claims"), "alpha", "pr-C");
  mkdirSync(dirname(claim), { recursive: true });
  writeFileSync(claim, JSON.stringify({ spec: "alpha", phase: "pr-C", sessionId: session("dead0003"), workspace: cwd, branch: "feat/alpha-pr-c", claimedAt: SENT }));
  const report = await f.tick();
  expect(report).toContain("Settled: alpha babysit C");
  expect(existsSync(claim)).toBeFalse();
  expect(f.targets()).toEqual([]);
  expect(f.store.read()).not.toContain("alpha babysit C\n");
});

test("a babysitter whose id was never saved is found by its job, and closed once that job ended", async () => {
  const f = await crashedCrew();
  const cwd = join(f.root, "sitter");
  mkdirSync(cwd);
  const attempt = unwrap(await admitBackground(f.store, f.deps, f.store.read()!, { kind: "babysit", spec: "alpha", id: "A" }));
  expect(await attempt.bind(cwd)).toMatchObject({ ok: true });
  f.processes.push(...["dead0001", "dead0002"].map(id => ({ sessionId: session(id), jobId: id, state: "live" as const })));
  const job = (id: string, more = {}) => f.jobs.set(id, { sessionId: session(id), settled: true, updatedAt: SENT, name: "alpha babysit A", cwd, createdAt: "2026-10-12T22:01:00-07:00", ...more });
  const later = { ...f.deps, now: () => new Date("2026-10-12T22:20:00-07:00") };
  const tick = () => crewTick(f.root, ["--spec", "alpha", "--no-launch"], later, f.fake);
  // An earlier launch of the same group, another folder, and a launch that is still being saved.
  job("cafe0001", { createdAt: SENT });
  job("cafe0002", { cwd: "/elsewhere" });
  job("cafe0003", { createdAt: "2026-10-12T22:19:30-07:00" });
  expect(await tick()).toContain("Dispatch unconfirmed");
  expect(f.targets()).toContain("A");
  f.jobs.delete("cafe0003");
  job("cafe0004");
  expect(await tick()).toContain("Settled: alpha babysit A · worker not running (job finished)");
  expect(f.targets()).toEqual(["1", "2"]);
  expect(readReleased(f.common)).toMatchObject([{ fact: { backgroundId: "cafe0004", target: { kind: "babysit", id: "A" } } }]);
});

test("a Codex row whose reservation is gone closes on its release fact, and waits without one", async () => {
  const f = await crashedCrew();
  const row = { id: "codex-thread-9", title: "alpha execute 2", at: SENT };
  const others = f.run().launched.filter(entry => entry.id !== "dead0002");
  f.store.write(withLaunched(f.store.read()!, [...others, row]));
  expect(await f.tick("--no-launch")).toMatch(/^Waiting: alpha execute 2 .*no Codex in this test/m);
  expect(f.run().launched).toContainEqual(row);
  writeReleased(f.common, { schemaVersion: 1, launchKey: "old-key", target: { kind: "execute", spec: "alpha", id: "2" }, run: "run-alpha.md",
    cwd: join(f.root, "lane-2"), source: LOCAL_CODEX, session: "thread-9", at: SENT });
  await f.tick("--no-launch");
  expect(f.run().launched).not.toContainEqual(row);
});
