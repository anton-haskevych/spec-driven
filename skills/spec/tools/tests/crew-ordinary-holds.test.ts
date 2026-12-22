import { expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { specLayout } from "../pr/groups";
import { crewStart } from "../commands/crew/overseer";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { controllerToken, parseRunFile, withLaunched } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";
import { specFixture } from "./board-factories";
import { liveSession, phaseState } from "./factories";
import { lanes, unwrap } from "./crew-tick-fixture";

test.each([false, true])("a missing run row holds the lane before slicing, receipt %s", async receipt => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha", workers: 2 });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    writeFileSync(path, readFileSync(path, "utf8").replace("runner: anton-haskevych", "runner: spec-tests"));
    const store = unwrap(runFileStore(root, deps.runner, "alpha"));
    const saved = unwrap(await admitBackground(store, deps, store.read()!, { kind: "execute", spec: "alpha", id: "1a" }));
    const cwd = join(root, "lane");
    expect(await saved.bind(cwd)).toMatchObject({ ok: true });
    const job = { ...agent("job1", "working", "alpha execute 1a"), cwd };
    deps.agents = () => ({ ok: true, value: [job] });
    if (receipt) expect(await saved.receipt("job1")).toBeTrue();
    writeFileSync(path, store.read()! + "\nchanged\n");
    const world = lanes();
    world.ready = [world.ready[0]!, world.ready[3]!, world.ready[1]!, world.ready[2]!];
    const { fake, calls } = tickPorts({ ...world, ready: world.ready.filter(r => r.spec === "alpha") }, [job]);
    const tick = () => crewTick(root, ["--spec", "alpha", "--controller", controllerToken(store.read()!)], deps, fake);
    if (receipt) {
      const duplicate = { ...job, sessionId: "someone-else" };
      for (const jobs of [[job, duplicate], [duplicate, job]]) {
        const { fake: ambiguous } = tickPorts(world, jobs);
        await crewTick(root, ["--spec", "alpha", "--no-launch"], deps, ambiguous);
        expect(parseRunFile(store.read()!).launched).toEqual([]);
      }
    }
    const report = await tick();
    expect(calls.launched).toEqual(["alpha 3"]);
    expect(parseRunFile(readFileSync(path, "utf8")).launched.map(e => e.id)).toEqual(receipt ? ["job1"] : []);
    if (!receipt) expect(report).toContain("unconfirmed");
    expect(readReservations(join(root, ".git"))).toHaveLength(1);
    if (receipt) {
      deps.env = { CLAUDE_CODE_SESSION_ID: "next" };
      deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: "next", cwd: root, status: "busy" })] });
      expect(await crewStart(root, ["--spec", "alpha", "--from", controllerToken(store.read()!)], deps, async () => ({ ok: true, lines: [] }))).toContain("taken over");
      job.state = "done";
      expect(await tick()).toContain("1 closed out");
      expect(calls.stopped).toEqual(["job1"]);
      expect(readReservations(join(root, ".git"))).toEqual([]);
    } else {
      for (const state of world.states.values()) for (const phase of state.phases) phase.done = true;
      const again = await tick();
      expect(again).not.toContain("Finished:");
      expect(again).not.toContain("PR moment");
      expect(readReservations(join(root, ".git"))).toHaveLength(1);
    }
  } finally { tree.cleanup(); }
});

test.each([false, true])("an uncertain or recovered independent sitter leaves final delivery visible, receipt %s", async receipt => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    writeFileSync(path, readFileSync(path, "utf8").replace("runner: anton-haskevych", "runner: spec-tests"));
    const store = unwrap(runFileStore(root, deps.runner, "alpha"));
    const saved = unwrap(await admitBackground(store, deps, store.read()!, { kind: "babysit", spec: "alpha", id: "B" }));
    const cwd = join(root, "lane");
    expect(await saved.bind(cwd)).toMatchObject({ ok: true });
    const job = { ...agent("job1", "working", "alpha babysit B"), cwd };
    deps.agents = () => ({ ok: true, value: [job] });
    if (receipt) expect(await saved.receipt("job1")).toBeTrue();
    const world = lanes();
    const state = world.states.get("alpha")!;
    for (const p of state.phases) p.done = true;
    const layouts = new Map([["alpha", specLayout(state, { cutFrom: "c0ffee", shipAlone: ["B"] })]]);
    const { fake, calls } = tickPorts({ states: world.states, layouts }, [job]);
    for (let i = 0; i < 2; i++) {
      const result = await crewTick(root, ["--spec", "alpha"], deps, fake);
      expect(result).toContain("PR moment: alpha final PR");
      expect(result).not.toContain("PR group ready: alpha B");
      expect(readReservations(join(root, ".git"))).toHaveLength(1);
    }
    expect(calls.launched).toEqual([]);
  } finally { tree.cleanup(); }
});

test("a reused short ID closes the old row without reading or stopping the other job", async () => {
  const tree = crewTree();
  try {
    const path = tree.run({ launched: [{ id: "old", title: "alpha babysit A", at: "then" }] });
    const root = realpathSync(tree.root);
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const { fake, calls } = tickPorts({}, [agent("old", "done", "different babysit A")]);
    deps.agents = fake.agents;
    const lastWords = () => { throw Error("read someone else's report"); };
    expect(await crewTick(root, [], deps, { ...fake, lastWords })).toContain("1 closed out");
    expect(calls.stopped).toEqual([]);
    expect(readFileSync(path, "utf8")).not.toContain("- old · alpha babysit A");
  } finally { tree.cleanup(); }
});

test("a released partial phase survives restart, pause and a lost replacement receipt", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const path = tree.run({ spec: "alpha" });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    writeFileSync(path, readFileSync(path, "utf8").replace("runner: anton-haskevych", "runner: spec-tests"));
    const store = unwrap(runFileStore(root, deps.runner, "alpha"));
    const target = { kind: "execute", spec: "alpha", id: "8b" } as const;
    const job = { ...agent("j1", "done", "alpha execute 8b"), cwd: join(root, "lane") };
    deps.agents = () => ({ ok: true, value: [job] });
    const first = unwrap(await admitBackground(store, deps, store.read()!, target));
    expect(await first.bind(job.cwd)).toMatchObject({ ok: true });
    expect(await first.receipt("j1")).toBeTrue();
    store.write(withLaunched(store.read()!, [{ id: "j1", title: job.name!, at: "then" }]));
    const raw = "Crew: needs you 0 · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
    const { node: _, state } = specFixture("alpha", { phases: [phaseState({ id: "8b" })] });
    const ports = () => ({ ...tickPorts({ states: new Map([["alpha", state]]) }, [job]).fake, lastWords: () => raw });
    const tick = (extra = {}, args: string[] = []) => crewTick(root, ["--spec", "alpha", ...args], deps, { ...ports(), ...extra });
    await expect(tick({ stop() { throw Error("crash"); } })).rejects.toThrow("crash");
    expect(readReservations(join(root, ".git"))).toEqual([]);
    await tick({}, ["--no-launch"]);
    let sends = 0;
    const launch = async () => {
      const next = unwrap(await admitBackground(store, deps, store.read()!, target));
      expect(await next.bind(job.cwd)).toMatchObject({ ok: true });
      sends++;
      return { text: "lost reply" };
    };
    await tick({ launch });
    const retained = readReservations(join(root, ".git"));
    await tick({ launch });
    expect(sends).toBe(1);
    expect(retained).toHaveLength(1);
    expect(readReservations(join(root, ".git"))).toEqual(retained);
    expect(store.read()!.match(/stopped j1/g)).toHaveLength(1);
  } finally { tree.cleanup(); }
});
