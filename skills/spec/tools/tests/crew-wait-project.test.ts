import { ownerPending } from "../crew/decisions";
import { issueGrant, activeGrant, type Grant } from "../crew/run-authority";
import { withControl } from "../crew/controller";
import { OWN } from "./crew-tick-fast";
import { HOLD_LABEL, toPrRows } from "../pr/checks/rollup";
import { ghPrsAnswer } from "./pr-factories";
import { controllerToken } from "../crew/run-state";
import { specFixture, boardInputs, NOW } from "./board-factories";
import { selectionWorld } from "../commands/crew/tick-ports";
import { phaseState, phaseEdges } from "./factories";
import { expect, test } from "bun:test";
import { transferOwner } from "../crew/run-state";
import { writeFileSync, readFileSync, realpathSync } from "node:fs";
import { crewTick } from "../commands/crew/tick";
import { crewWait } from "../commands/crew/wait";
import { crewTree, agent, env, tickPorts } from "./crew-tick-fast";
import { claudeHostOf, fastCrewDeps, noCodex } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { waitDeps } from "./wait-deps";
import { sequencedRunner, stubRunner } from "./stub-runner";
import { join } from "node:path";
import { readClaudeWorkers } from "../runtime/claude/workers";
import { changePoller, checkRun } from "../commands/crew/coordinator-signals";
import { planSourceOf } from "../plan/read-plans";
import { questionDocPath } from "../plan/kinds";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { blobVersion, serializeDoc } from "../record/document";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";

test("wait never acknowledges a hold, tick does, and a changed reason wakes on restart", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const title = "alpha execute 1";
    const path = tree.run({ spec: "alpha", launched: [{ id: "w", title, at: "start" }] });
    const job = { ...agent("w", "blocked", title), cwd: root, waitingFor: "permission" };
    const agents = () => ({ ok: true as const, value: [job] });
    const deps = fastCrewDeps(root, { env, agents });
    const runner = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]],
      [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]],
      [["git", "ls-remote"], [{}]],
    ]);
    const wait = () => crewWait(root, ["w", "--timeout", "1m"], waitDeps(root, { runner, jobs: [job] }));
    const original = readFileSync(path, "utf8");
    expect(await wait()).toContain("permission");
    expect(await wait()).toContain("permission");
    expect(readFileSync(path, "utf8")).toBe(original);
    const tick = () => crewTick(root, ["--spec", "alpha"], deps, tickPorts({}, [job]).fake);
    await tick();
    expect(await wait()).toBe("heartbeat");
    job.waitingFor = "approval";
    expect(await wait()).toContain("approval");
    const pending = wait();
    const prior = readFileSync(path, "utf8");
    const successor = transferOwner(prior, "other", "mac")!;
    writeFileSync(path, successor);
    expect(await pending).toContain("controller changed");
    expect(readFileSync(path, "utf8")).toBe(successor);
  } finally { tree.cleanup(); }
});


function snapshot(docs: Record<string, unknown>) {
  const blobs = Object.entries(docs).map(([path, doc]) => {
    const text = serializeDoc(doc);
    return { path, text, sha: blobVersion(text) };
  });
  return {
    tree: { stdout: blobs.map(b => "100644 blob " + b.sha + "\t" + b.path + "\0").join("") },
    batch: { stdout: blobs.map(b => b.sha + " blob " + Buffer.byteLength(b.text) + "\n" + b.text + "\n").join("") },
  };
}

test("partial task progress stays quiet, then a remote-only answer wakes once with the same plan version", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const title = "alpha execute 1";
    const path = tree.run({ spec: "alpha", launched: [{ id: "w", title, at: "start" }] });
    const job = { ...agent("w", "working", title), cwd: root };
    const question = questionDoc({ about: "alpha#1" });
    const docs = (done: boolean, answered = false) => ({
      ...joinedDocs("alpha", [phaseDoc({ code: false, tasks: [task({ done }), task({ id: "1.2" })] })]),
      [questionDocPath("alpha", "q1")]: answered ? { ...question, answer: { by: "me", at: "now", text: "go" } } : question,
    });
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs(false)) });
    await crewTick(root, ["--spec", "alpha"], fastCrewDeps(root, { env, agents: () => ({ ok: true, value: [job] }) }), tickPorts({ plans }, [job]).fake);
    const original = readFileSync(path, "utf8");
    const a = "a".repeat(40), b = "b".repeat(40);
    const progress = snapshot(docs(true)), answer = snapshot(docs(true, true));
    const runner = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]],
      [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{ stdout: RECORD_TRACKING_REF + "\t" + a + "\t\n" }]],
      [["git", "ls-remote"], [a, b].map(sha => ({ stdout: sha + "\t" + RECORD_REF + "\n" }))],
      [["git", "fetch"], [{}]], [["git", "remote"], [{}]],
      [["git", "ls-tree"], [progress.tree, answer.tree]],
      [["git", "cat-file"], [progress.batch, answer.batch]],
    ]);
    const clock = fakeClock();
    const result = await crewWait(root, ["w"], waitDeps(root, { runner, clock, jobs: [job] }));
    expect(result).toContain("alpha q1");
    expect(clock.now()).toBe(60_000);
    const reads = (name: string) => runner.calls.filter(c => c[1] === name).length;
    expect([reads("ls-remote"), reads("fetch"), reads("cat-file")]).toEqual([2, 1, 2]);
    expect(readFileSync(path, "utf8")).toBe(original);
  } finally { tree.cleanup(); }
});

test("a handled hold stays quiet through restart and wakes on a local handoff", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const title = "alpha execute 1";
    tree.run({ spec: "alpha", launched: [{ id: "w", title, at: "start" }] });
    tree.write("docs/specs/alpha/CLAUDE.md", "# Alpha");
    tree.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work → `phases/phase-1.md`");
    const job = { ...agent("w", "blocked", title), cwd: root, waitingFor: "permission" };
    const runner = sequencedRunner([
      [["git", "rev-parse", "HEAD"], [{ stdout: "commit" }]],
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]],
      [["git", "--no-optional-locks"], [{}]],
      [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]],
      [["git", "ls-remote"], [{}]],
    ]);
    const wait = () => crewWait(root, ["w", "--interval", "7s", "--remote-interval", "10s", "--timeout", "21s"],
      waitDeps(root, { runner, jobs: [job] }));
    const { fake } = tickPorts({}, [job]);
    const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: [job] }), gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: "commit" }]] });
    expect(await wait()).toContain("permission");
    await crewTick(root, ["--spec", "alpha"], deps, fake);
    const active = wait();
    expect(await wait()).toContain("already waiting");
    expect(await active).toBe("heartbeat");
    expect(runner.calls.filter(c => c[1] === "ls-remote")).toHaveLength(3);
    tree.write("docs/specs/alpha/in-flight/phase-1.md", "Ready for the next worker");
    expect(await wait()).toContain("phase-1.md");
  } finally { tree.cleanup(); }
});

test.each([true, false])("a sleeping crew tracks only actual dependencies, named = %s", async named => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run(named ? { spec: "alpha" } : {});
    const consumer = specFixture("alpha", { phases: [phaseState({ edges: phaseEdges({ declared: true, needs: ["beta#1"] }) })] });
    const producer = specFixture("beta", { phases: [phaseState({ id: "1" })], meta: { owner: "someone-else" } });
    const docs = (done: boolean) => joinedDocs("beta", [phaseDoc({ tasks: [task({ done })] })]);
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs(false)) });
    const world = selectionWorld(boardInputs([consumer, producer], { plans, sessions: { ok: true, value: [] } }), NOW);
    await crewTick(root, named ? ["--spec", "alpha"] : [], fastCrewDeps(root, { env }), tickPorts(world, []).fake);
    const a = "a".repeat(40), b = "b".repeat(40);
    const quiet = snapshot({ ...docs(false), ...joinedDocs("outside", [phaseDoc()], named ? {} : { owner: "someone-else" }) });
    const done = snapshot(docs(true));
    const runner = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]], [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]], [["git", "ls-remote"], [a, b].map(sha => ({ stdout: sha + "\t" + RECORD_REF }))],
      [["git", "fetch"], [{}]], [["git", "remote"], [{}]],
      [["git", "ls-tree"], [quiet.tree, done.tree]], [["git", "cat-file"], [quiet.batch, done.batch]],
    ]);
    const clock = fakeClock();
    const token = controllerToken(readFileSync(path, "utf8"));
    expect(await crewWait(root, ["--controller", token], waitDeps(root, { runner, clock }))).toContain("beta 1 complete");
    expect(clock.now()).toBe(60_000);
  } finally { tree.cleanup(); }
});

test("a second review at the same held head wakes the idle owner without a board write", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const item = specFixture("alpha", { phases: [phaseState({ code: true, done: true })] });
    const row = (id: string) => ({ number: 41, state: "OPEN", headRefName: "feat/alpha", headRefOid: "head",
      labels: [{ name: HOLD_LABEL }], reviewDecision: "CHANGES_REQUESTED", latestReviews: [{ id, state: "CHANGES_REQUESTED" }] });
    const tick = (id: string, deps = fastCrewDeps(root, { env })) => {
      const world = selectionWorld(boardInputs([item], { sessions: { ok: true, value: [] },
        prs: { ok: true, value: toPrRows([row(id)], [], []) } }), NOW);
      return crewTick(root, ["--spec", "alpha"], deps, tickPorts(world, []).fake);
    };
    await tick("first");
    const before = readFileSync(path, "utf8");
    const offline = selectionWorld(boardInputs([item], { sessions: { ok: true, value: [] },
      prs: { ok: false, reason: "review offline" } }), NOW);
    expect(await crewTick(root, ["--spec", "alpha"], fastCrewDeps(root, { env }), tickPorts(offline, []).fake))
      .toContain("review offline");
    expect(readFileSync(path, "utf8")).toBe(before);
    const runner = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]], [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]], [["git", "ls-remote"], [{}]],
      [["gh", "api", "graphql"], ["first", "second"].map(id => ghPrsAnswer({ 41: row(id) }))],
    ]);
    const clock = fakeClock();
    const wait = () => crewWait(root, ["--controller", controllerToken(readFileSync(path, "utf8")), "--timeout", "70s"], waitDeps(root, { runner, clock }));
    expect(await wait()).toContain("PR #41 review");
    expect(clock.now()).toBe(60000);
    await tick("second");
    expect(await wait()).toBe("heartbeat");
    const merged = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]], [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]], [["git", "ls-remote"], [{}]],
      [["gh", "api", "graphql"], [ghPrsAnswer({ 41: { ...row("second"), state: "MERGED" } })]],
    ]);
    const token = controllerToken(readFileSync(path, "utf8"));
    expect(await crewWait(root, ["--controller", token], waitDeps(root, { runner: merged, clock }))).toContain("PR #41 review");
    const store = { path, read: () => readFileSync(path, "utf8"), write: (value: string) => writeFileSync(path, value) };
    const binding = { repository: root + "/.git", checkout: root, machine: "mac", runtime: "claude" as const,
      epoch: "epoch", revision: "sha256:" + "a".repeat(64), generation: "b".repeat(64) };
    const bound = issueGrant(transferOwner(store.read(), OWN, "mac")!, binding);
    await withControl(store, store.read(), undefined, () => store.write(bound));
    const deps = fastCrewDeps(root);
    deps.pass = { grant: activeGrant(bound, binding)!, currentPackage: () => true, authorized: () => true };
    await tick("second");
    await tick("third", deps);
    expect(ownerPending(store.read())).toBeTrue();
    await tick("third");
    await tick("third", deps);
    expect(ownerPending(store.read())).toBeFalse();
  } finally { tree.cleanup(); }
});

const DIED = "a1234567", STARTED = "Sat Dec 19 22:00:00 2026";
// Above every real pid. Linux also reads the real /proc, where a small number is somebody's live process.
const WORKER_PID = 20_000_001;

// One worker in a real Claude home. Its job file says it works and changed just now, as when a worker crashes.
function busyWorker() {
  const tree = crewTree();
  const root = realpathSync(tree.root);
  const title = "alpha execute 1", at = "2026-12-20T10:00:00Z";
  const clock = fakeClock();
  const now = () => new Date(Date.parse("2026-12-20T12:00:00Z") + clock.now());
  const path = tree.run({ spec: "alpha", launched: [{ id: DIED, title, at }] });
  const job = { sessionId: DIED + "-1234-4567-8912-123456789abc", name: title, cwd: root };
  tree.write("home/jobs/" + DIED + "/state.json", JSON.stringify({ ...job, state: "working", updatedAt: now().toISOString() }));
  const session = (pid: number, more: object) => tree.write("home/sessions/" + pid + ".json", JSON.stringify({ pid, procStart: STARTED, status: "busy", updatedAt: at, cwd: root, ...more }));
  session(1, { sessionId: OWN });
  session(WORKER_PID, { ...job, jobId: DIED });
  let crashAt = Infinity;
  const crashed = () => clock.now() >= crashAt;
  const probe = (pid: number) => { if (pid === WORKER_PID && crashed()) throw Object.assign(Error("gone"), { code: "ESRCH" }); };
  const ps = { run: () => ({ code: 0, stderr: "", stdout: "1 " + STARTED + "\n" + (crashed() ? "" : WORKER_PID + " " + STARTED + "\n") }) };
  const runner = stubRunner([[["git", "rev-parse"], { stdout: root + "/.git" }], [["git", "symbolic-ref"], { code: 1 }],
    [["git", "for-each-ref"], {}], [["git", "ls-remote"], {}]]);
  const deps = { ...waitDeps(root, { runner, clock }), now,
    hosts: { claude: claudeHostOf(() => readClaudeWorkers(join(root, "home"), ps, now(), probe)), codex: noCodex } };
  return { root, path, clock, deps, session, job, crash: (after: number) => { crashAt = after; }, [Symbol.dispose]: () => tree.cleanup() };
}

test("a worker that dies while its job file still says working ends the wait within seconds", async () => {
  using crew = busyWorker();
  crew.crash(30_000);
  const line = await crewWait(crew.root, [DIED], crew.deps);
  expect(line).toStartWith(DIED + " alpha execute 1 · ");
  expect(line).toContain("stopped");
  expect(crew.clock.now()).toBeGreaterThanOrEqual(30_000);
  expect(crew.clock.now()).toBeLessThanOrEqual(35_000);
});

test("a worker that asks in a dialog ends the wait, although its job file says working", async () => {
  using crew = busyWorker();
  crew.session(WORKER_PID, { ...crew.job, jobId: DIED, status: "waiting", waitingFor: "input needed" });
  expect(await crewWait(crew.root, [DIED], crew.deps)).toContain("waits for input needed");
});

test("the coordinator's check sees the same death", async () => {
  using crew = busyWorker();
  const text = readFileSync(crew.path, "utf8");
  const binding = { repository: crew.root + "/.git", checkout: crew.root, machine: "mac", runtime: "claude" as const,
    epoch: "epoch", revision: "sha256:" + "a".repeat(64), generation: "b".repeat(64) };
  const store = { path: crew.path, projectDir: crew.root, read: () => text, write() {} };
  const check = () => checkRun(store, text, { version: 2, id: "g", stage: "routine", controller: "c", binding } as Grant, false, undefined, crew.deps);
  expect(await check()).toBeUndefined();
  crew.crash(0);
  expect(await check()).toMatchObject({ kind: "worker", message: expect.stringMatching(new RegExp(DIED + ".*stopped")) });
});

test("a poller tells only what changed since its last look", () => {
  let files = "a", workers = "x";
  const told: string[] = [];
  const poll = changePoller([[() => files, () => told.push("files")], [() => workers, () => told.push("workers")]]);
  poll();
  files = "b";
  poll(); poll();
  workers = "y";
  poll();
  expect(told).toEqual(["files", "workers"]);
});
