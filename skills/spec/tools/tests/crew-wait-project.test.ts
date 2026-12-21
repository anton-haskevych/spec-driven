import { ownerPending } from "../crew/decisions";
import { issueGrant, activeGrant } from "../crew/run-authority";
import { withControl } from "../commands/crew/controller";
import { crewRuntime } from "../commands/crew/runtime";
import { OWN } from "./crew-tick-fast";
import { HOLD_LABEL } from "../pr/actions/hold";
import { toPrRows } from "../pr/checks/rollup";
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
import { fastCrewDeps } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { sequencedRunner } from "./stub-runner";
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
    const deps = fastCrewDeps(root, { env });
    const runner = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]],
      [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]],
      [["git", "ls-remote"], [{}]],
      [["claude", "agents"], [{ stdout: JSON.stringify([job]) }]],
    ]);
    const wait = () => crewWait(root, ["w", "--timeout", "1m"], { runner, clock: fakeClock(), env });
    const original = readFileSync(path, "utf8");
    expect(await wait()).toContain("permission");
    expect(await wait()).toContain("permission");
    expect(readFileSync(path, "utf8")).toBe(original);
    const tick = () => crewTick(root, ["--spec", "alpha"], deps, tickPorts({}, [job]).fake);
    await tick();
    expect(await wait()).toBe("heartbeat");
    job.waitingFor = "approval";
    await tick();
    expect(await wait()).toContain("permission");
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
    await crewTick(root, ["--spec", "alpha"], fastCrewDeps(root, { env }), tickPorts({ plans }, [job]).fake);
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
      [["claude", "agents"], [{ stdout: JSON.stringify([job]) }]],
    ]);
    const clock = fakeClock();
    const result = await crewWait(root, ["w"], { runner, clock, env });
    expect(result).toContain("alpha q1");
    expect(clock.now()).toBe(60_000);
    const reads = (name: string) => runner.calls.filter(c => c[1] === name).length;
    expect([reads("agents"), reads("ls-remote"), reads("fetch"), reads("cat-file")]).toEqual([4, 2, 1, 2]);
    expect(readFileSync(path, "utf8")).toBe(original);
  } finally { tree.cleanup(); }
});

test("a retained terminal hold stays quiet through restart and wakes on a local handoff", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const title = "alpha execute 1";
    tree.run({ spec: "alpha", launched: [{ id: "w", title, at: "start" }] });
    tree.write("docs/specs/alpha/CLAUDE.md", "# Alpha");
    tree.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work → `phases/phase-1.md`");
    const job = { ...agent("w", "done", title), cwd: root };
    const runner = sequencedRunner([
      [["git", "rev-parse", "HEAD"], [{ stdout: "commit" }]],
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]],
      [["git", "--no-optional-locks"], [{}]],
      [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]],
      [["git", "ls-remote"], [{}]],
      [["claude", "agents"], [{ stdout: JSON.stringify([job]) }]],
    ]);
    const wait = () => crewWait(root, ["w", "--interval", "7s", "--remote-interval", "10s", "--timeout", "21s"],
      { runner, clock: fakeClock(), env });
    const { fake } = tickPorts({}, [job], { w: { kind: "missing", missing: ["handoff"] } });
    const deps = fastCrewDeps(root, { env, gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: "commit" }]] });
    expect(await wait()).toBe("w done");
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
    expect(await crewWait(root, ["--controller", token], { runner, clock, env })).toContain("beta 1 complete");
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
      [["gh", "pr", "view", "41"], ["first", "second"].map(id => ({ stdout: JSON.stringify(row(id)) }))],
    ]);
    const clock = fakeClock();
    const wait = () => crewWait(root, ["--controller", controllerToken(readFileSync(path, "utf8")), "--timeout", "70s"], { runner, clock, env });
    expect(await wait()).toContain("PR #41 review");
    expect(clock.now()).toBe(60000);
    await tick("second");
    expect(await wait()).toBe("heartbeat");
    const merged = sequencedRunner([
      [["git", "rev-parse"], [{ stdout: root + "/.git" }]], [["git", "symbolic-ref"], [{ code: 1 }]],
      [["git", "for-each-ref"], [{}]], [["git", "ls-remote"], [{}]],
      [["gh", "pr", "view", "41"], [{ stdout: JSON.stringify({ ...row("second"), state: "MERGED" }) }]],
    ]);
    const token = controllerToken(readFileSync(path, "utf8"));
    expect(await crewWait(root, ["--controller", token], { runner: merged, clock, env })).toContain("PR #41 review");
    const store = { path, read: () => readFileSync(path, "utf8"), write: (value: string) => writeFileSync(path, value) };
    const binding = { repository: root + "/.git", checkout: root, machine: "mac", runtime: "claude" as const,
      epoch: "epoch", revision: "sha256:" + "a".repeat(64), generation: "b".repeat(64) };
    const bound = issueGrant(transferOwner(store.read(), OWN, "mac")!, binding);
    await withControl(store, store.read(), undefined, () => store.write(bound));
    const deps = fastCrewDeps(root);
    deps.scheduledRuntime = crewRuntime(deps);
    deps.pass = { grant: activeGrant(bound, binding)!, currentPackage: () => true, authorized: () => true };
    await tick("second");
    await tick("third", deps);
    expect(ownerPending(store.read())).toBeTrue();
    await tick("third");
    await tick("third", deps);
    expect(ownerPending(store.read())).toBeFalse();
  } finally { tree.cleanup(); }
});
