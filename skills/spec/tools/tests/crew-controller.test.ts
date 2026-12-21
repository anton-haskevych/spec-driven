import { currentOwner } from "../crew/slot-admission";
import { withControl } from "../commands/crew/controller";
import { writeAtomically } from "../core/session-state";
import { pauseIdentity, pauseFile, storedGrant, issueGrant, activeGrant, witnessed } from "../crew/run-authority";
import { setPaused } from "../commands/crew/pause";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { directCrew } from "../commands/crew/controller";
import { crewStart } from "../commands/crew/overseer";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { crewRequest } from "../runtime/codex/ordinary-crew";
import { crewTick } from "../commands/crew/tick";
import { withState, transferOwner, controllerToken, parseRunFile } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, OWN, tickPorts } from "./crew-tick-fast";
import { questionDoc } from "./record-factories";
import { liveSession } from "./factories";

test("one successor wins and a returning owner cannot use the previous decision or tick", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const read = () => readFileSync(path, "utf8");
    const args = ["--spec", "alpha"];
    const actor = (sessionId: string) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: sessionId },
      sessions: [liveSession({ sessionId, status: "busy", cwd: root })] });
    const take = (id: string, seen: string) => crewStart(root, [...args, "--from", seen], actor(id));
    const initial = controllerToken(read());
    const decision = { ...questionDoc({ id: "q1", about: "alpha#1" }), spec: "alpha", version: "revision-one" };
    const approval = { ...decision, id: "q2", kind: "gate" as const };
    const { fake: questions } = tickPorts({ questions: [decision, approval] }, []);
    const check = (id: string) => crewTick(root, [...args, "--controller", controllerToken(read())], actor(id), questions);
    expect(await check(OWN)).toContain("Decide: q1");
    expect(await check(OWN)).not.toContain("Decide: q1");
    const raced = await Promise.all(["second", "third"].map(id => take(id, initial)));
    expect(raced.filter(s => s.includes("taken over"))).toHaveLength(1);
    const successor = parseRunFile(read()).overseer!;
    expect(["second", "third"]).toContain(successor);
    const seen = controllerToken(read());
    const delivered = await check(successor);
    expect(delivered).toContain("Decide: q1");
    expect(delivered).toContain("Question: q2");
    expect(delivered).toContain("--if-version revision-one");
    expect(await check(successor)).not.toMatch(/Decide:|Question:/);
    decision.version = "revision-two";
    const changed = await check(successor);
    expect(changed).toContain("--if-version revision-two");
    expect(changed).not.toContain("Question: q2");
    expect(changed).toContain("1 approval open");
    const calls: string[][] = [];
    const answer = (id: string, token: string) => directCrew(root, [...args, token, "question", "answer", "alpha", "q1", "later"],
      actor(id), async command => { calls.push(command); return "answered"; });
    expect(await answer(OWN, initial)).toContain("changed");
    expect(await take(OWN, seen)).toContain("taken over");
    expect(await check(OWN)).toContain("Decide: q1");
    const before = read();
    expect(await answer(OWN, initial)).toContain("changed");
    const { fake, calls: effects } = tickPorts({}, []);
    const observe = fake.world;
    fake.world = async () => { throw Error("reached board sync"); };
    const tick = (id: string, token: string) => {
      const argv = ["spec", "oversee alpha", "sha256:" + "a".repeat(64), "--", "crew", "tick", "alpha", "--controller", token, "--no-launch"];
      return crewTick(root, crewRequest(ordinaryRequest(argv, root)).args.slice(2), actor(id), fake);
    };
    expect(await tick(OWN, initial)).toContain("changed");
    expect(await tick(successor, controllerToken(before))).toContain("changed");
    expect(effects).toEqual({ stopped: [], launched: [] });
    expect(read()).toBe(before);
    expect(calls).toEqual([]);
    expect(await answer(OWN, controllerToken(before))).toBe("answered");
    expect(calls).toHaveLength(1);
    fake.world = observe;
    expect(await tick(OWN, controllerToken(before))).toContain("0 launched");
  } finally { tree.cleanup(); }
});

test("a transfer cannot cross an in-flight controller effect, even with explicit force", async () => {
  const tree = crewTree();
  const gate = Promise.withResolvers<void>();
  try {
    const root = realpathSync(tree.root);
    const deps = (id: string) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: id },
      sessions: [OWN, "next"].map(sessionId => liveSession({ sessionId, status: "busy", cwd: root })) });
    const path = tree.run();
    const before = readFileSync(path, "utf8");
    const take = () => crewStart(root, ["--replace", controllerToken(before)], deps("next"));
    const { fake } = tickPorts({}, []);
    const observe = fake.world;
    fake.world = async () => { await gate.promise; return observe(); };
    const pending = crewTick(root, [], deps(OWN), fake);
    try {
      expect(await take()).toContain("changed");
      expect(readFileSync(path, "utf8")).toBe(before);
    } finally { gate.resolve(); await pending; }
    expect(await take()).toContain("taken over");
  } finally { tree.cleanup(); }
});

test("an active legacy board owner can hand off once without restarting or granting a new decision", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ workers: 4, launched: [{ id: "busy", title: "alpha execute 1", at: "then" }] });
    const read = () => readFileSync(path, "utf8");
    const before = read();
    const sessions = [OWN, "next"].map(sessionId => liveSession({ sessionId, status: "busy", cwd: root }));
    const actor = (id: string) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: id }, sessions });
    const owner = actor(OWN);
    const next = actor("next");
    const initial = controllerToken(before);
    expect(await setPaused(root, "pause", ["--controller", initial], owner)).toContain("stood-down");
    expect(await crewStart(root, ["--from", initial], next)).toContain("live overseer");
    expect(await setPaused(root, "handoff", ["--controller", initial], owner)).toContain("handed off");
    const offered = read();
    const observed = controllerToken(offered);
    expect(observed).not.toBe(initial);
    expect(await crewStart(root, ["--from", initial], next)).toContain("changed");
    expect(await crewStart(root, ["--replace", observed], owner)).not.toContain("Controller:");
    expect(await setPaused(root, "resume", ["--controller", observed], owner)).toContain("changed");
    expect(await directCrew(root, [observed, "ship", "alpha", "auto"], owner, async () => "issued")).toContain("changed");
    expect(await crewTick(root, ["--controller", observed], owner)).toContain("changed");
    expect(read()).toBe(offered);
    expect(await crewStart(root, ["--from", observed], next)).toContain("taken over");
    const moved = read();
    expect(parseRunFile(moved)).toMatchObject({ overseer: "next", state: "stood-down", caps: { workers: 4 },
      launched: parseRunFile(before).launched });
    expect(await crewStart(root, ["--from", observed], owner)).toContain("changed");
    expect(read()).toBe(moved);
  } finally { tree.cleanup(); }
});

test("one pause wins over an earlier board read, even when the owner immediately resumes", async () => {
  const tree = crewTree();
  const release = Promise.withResolvers<void>();
  const reading = Promise.withResolvers<void>();
  const root = realpathSync(tree.root);
  const path = tree.run({ spec: "alpha" });
  const read = () => readFileSync(path, "utf8");
  const deps = fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: OWN } });
  const args = ["--spec", "alpha", "--controller", controllerToken(read())];
  const { fake, calls } = tickPorts({}, []);
  const observe = fake.world;
  fake.world = async () => { reading.resolve(); await release.promise; return observe(); };
  const tick = crewTick(root, args, deps, fake);
  try {
    await reading.promise;
    const pause = setPaused(root, "pause", args, deps);
    release.resolve();
    expect(await pause).toContain("stood-down");
    expect(parseRunFile(read()).state).toBe("stood-down");
    expect(await setPaused(root, "resume", args, deps)).toContain("running");
    expect(calls.launched).toEqual([]);
  } finally { release.resolve(); await tick; tree.cleanup(); }
});

test("a delegation is specific to the run and cannot survive transfer or a pause and resume", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const read = () => readFileSync(path, "utf8");
    const deps = fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: OWN } });
    const initial = transferOwner(read(), OWN, "mac")!;
    const context = { repository: root + "/.git", checkout: root, machine: "mac", epoch: "one",
      revision: "sha256:" + "a".repeat(64), runtime: "claude" as const, generation: "a".repeat(64) };
    const bound = issueGrant(initial, context, { job: "one", key: "first", phase: "1" });
    writeFileSync(path, bound);
    const args = ["--spec", "alpha", "--controller", controllerToken(initial)];
    expect(activeGrant(bound, context)?.job).toBe("one");
    for (const field of ["machine", "repository", "checkout", "revision", "epoch", "generation"]) {
      expect(activeGrant(bound, { ...context, [field]: "different" })).toBeUndefined();
    }
    expect(activeGrant(bound + "\n## Delegated successor\n", context)).toBeUndefined();
    expect(activeGrant(transferOwner(bound, "other", "mac")!, context)).toBeUndefined();
    await setPaused(root, "pause", args, deps);
    const pending = pauseFile({ path, read, write() {} });
    writeFileSync(pending, pauseIdentity(bound));
    await setPaused(root, "resume", args, deps);
    expect(await setPaused(root, "pause", args, deps)).toContain("stood-down");
    await setPaused(root, "resume", args, deps);
    expect(controllerToken(read())).toBe(controllerToken(initial));
    expect(activeGrant(read(), context)).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("an older pause and resume cannot silently restore a witnessed scheduling decision", async () => {
  const tree = crewTree();
  try {
    const path = tree.run({ spec: "alpha" });
    const store = { path, read: () => readFileSync(path, "utf8"), write: (text: string) => writeFileSync(path, text) };
    const before = store.read();
    const binding = { repository: realpathSync(tree.root) + "/.git", checkout: realpathSync(tree.root), machine: "mac", epoch: "one",
      revision: "sha256:" + "a".repeat(64), runtime: "claude" as const, generation: "a".repeat(64) };
    const active = issueGrant(transferOwner(before, OWN, "mac")!, binding, { job: "one", key: "first", phase: "1" });
    await withControl(store, before, undefined, () => store.write(active));
    expect(witnessed(path, active)).toBeTrue();
    const updated = active + "\n## Scheduling decisions\npending\n";
    const child = Bun.spawnSync([process.execPath, "-e", `
      import {withControl} from "${import.meta.dir}/../commands/crew/controller";
      import {readIfPresent, changeIfUnchanged} from "${import.meta.dir}/../claims/atomic-file";
      const path = ${JSON.stringify(path)};
      const read = () => readIfPresent(path);
      await withControl({ path, read }, read(), undefined, () => {
        if (changeIfUnchanged(path, read(), ${JSON.stringify(updated)})) process.exit(42);
      });`]);
    expect(child.exitCode, child.stderr.toString()).toBe(42);
    expect(store.read()).toBe(updated);
    expect(witnessed(path, updated)).toBeTrue();
    const request = { run: "run-alpha.md", repository: binding.repository, controller: pauseIdentity(updated),
      grant: storedGrant(updated)!.id, generation: binding.generation, target: "alpha", key: "turn", position: 1 };
    expect(currentOwner(request)).toBeTrue();
    writeAtomically(path, withState(active, "stood-down"));
    writeAtomically(path, updated);
    expect(witnessed(path, updated)).toBeFalse();
    expect(currentOwner(request)).toBeFalse();
  } finally { tree.cleanup(); }
});
