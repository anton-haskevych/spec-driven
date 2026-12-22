import { joinedSpecState, joinedPhaseMarks } from "../plan/state-source";
import { phaseDoc, specDoc } from "./record-factories";
import { selectionWorld } from "../commands/crew/tick-ports";
import { expect, test } from "bun:test";
import { appendFileSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { crewPreview } from "../commands/crew/readiness";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { heldClaim, phaseEdges, phaseState } from "./factories";

function calendar() {
  const fixture = specFixture("calendar", { phases: ["8b", "1a"].map(id =>
    phaseState({ id, edges: phaseEdges({ declared: true, pr: id === "8b" ? "H" : "C" }) })) });
  fixture.state.preferredOrder = [["1a"]];
  fixture.node.specBranch = { cutFrom: "main", shipAlone: [] };
  const inputs = boardInputs([fixture], { sessions: { ok: true, value: [] } });
  return { inputs, world: selectionWorld(inputs, NOW) };
}

test("calendar shows a conflicting transfer before launch and respects available workers after it clears", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const spec = "calendar";
    const path = tree.run({ spec, workers: 2 });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const store = unwrap(runFileStore(root, deps.runner, spec));
    const { inputs, world } = calendar();
    const preview = () => crewPreview(root, spec, deps, inputs);
    const { fake, calls } = tickPorts(world, []);
    const marker = tree.write(".git/spec-board/workspace.legacy-transfer", "pending");
    const before = readFileSync(path, "utf8");
    expect(await preview()).toContain("Crew picks none");
    expect(await preview()).toContain("workspace.legacy-transfer");
    expect(store.read()).toBe(before);
    expect(await admitBackground(store, deps, before, { kind: "execute", spec, id: "1a" }))
      .toMatchObject({ ok: false, reason: expect.stringContaining("workspace.legacy-transfer") });
    expect(await crewTick(root, ["--spec", spec], deps, fake)).toContain("workspace.legacy-transfer");
    expect(calls.launched).toEqual([]);
    expect(readFileSync(marker, "utf8")).toBe("pending");
    rmSync(marker);
    for (const workers of [1, 2]) {
      tree.run({ spec, workers });
      expect(await preview()).toContain(workers === 1 ? "Crew picks 1a ·" : "Crew picks 1a, 8b ·");
      calls.launched.length = 0;
      await crewTick(root, ["--spec", spec], deps, fake);
      expect(calls.launched).toEqual(["calendar 1a", "calendar 8b"].slice(0, workers));
    }
  } finally { tree.cleanup(); }
});

test("saved priority survives a retained B assignment, closed C tasks, ties and a continuation", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const spec = "split";
    const deps = fastCrewDeps(root, { env, gitAnswers: [[["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/split-pr-b^{commit}"], { code: 1 }]], machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const fixture = specFixture(spec);
    const order = [["4a"], ["3"], ["4b"], ["4e"], ["4c"]];
    const branch = { cutFrom: "main", shipAlone: [] };
    const ids = ["2", "3", "4a", "4c", "4b", "4e", "4f"];
    const phases = ids.map(id => phaseDoc({ id, pr: id.startsWith("4") ? "C" : "B",
      ...(id === "4f" && { retired: { reason: "deferred" } }),
      needs: id === "4b" || id === "4c" ? ["4a"] : id === "4e" ? ["4b"] : [] }));
    const plan = { spec: specDoc({ name: spec, phases: ids, preferredOrder: order, specBranch: branch }), phases };
    const complete = (id: string) => { phases.find(p => p.id === id)!.tasks[0]!.done = true; };
    complete("2");
    fixture.node.specBranch = branch;
    const check = async (expected: string[], held = false, resume = false) => {
      fixture.state = joinedSpecState(fixture.node.spec, () => undefined, plan);
      fixture.node.phases = joinedPhaseMarks(plan);
      const inputs = boardInputs([fixture], { sessions: { ok: true, value: [] } });
      const launched = held ? [{ id: "old", title: "split execute 2", at: "then" }] : [];
      const file = tree.run({ spec, workers: 2, launched });
      if (resume) appendFileSync(file, "\n## Continue phase\nsplit execute 4c\n");
      const result = await crewPreview(root, spec, deps, inputs);
      expect(result).toContain("Crew picks " + (expected.join(", ") || "none") + " ·");
      if (held) expect(result).toContain("assigned 2");
      const { fake, calls } = tickPorts(selectionWorld(inputs, NOW), []);
      await crewTick(root, ["--spec", spec], deps, fake);
      expect(calls.launched).toEqual(expected.map(id => "split " + id.split(" ")[0]));
    };
    await check(["4a"], true);
    await check(["4a", "3"]);
    complete("4a");
    complete("3");
    await check(["4b"]);
    complete("4b");
    await check(["4e"]);
    await check(["4c (resume)"], false, true);
    plan.spec.preferredOrder = [["4c", "4e"]];
    await check(["4c"]);
    complete("4c");
    complete("4e");
    await check([]);
  } finally { tree.cleanup(); }
});

test("a shared path, a different owner and missing observations are distinct holds", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    tree.run({ spec: "calendar" });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const shared = { phases: [phaseState({ id: "1" })], codeMapPaths: ["src/calendar.ts"] };
    const first = specFixture("calendar", shared);
    first.node.specBranch = { cutFrom: "main", shipAlone: [] };
    const other = specFixture("other", shared);
    const inputs = boardInputs([first, other], { claims: [heldClaim("live", { spec: "other" })], sessions: { ok: true, value: [] } });
    const preview = () => crewPreview(root, "calendar", deps, inputs);
    const answer = await preview();
    expect(answer).toContain("Crew picks none");
    expect(answer).toContain("other on src/calendar.ts");
    const { fake, calls } = tickPorts(selectionWorld(inputs, NOW), []);
    await crewTick(root, ["--spec", "calendar"], deps, fake);
    expect(calls.launched).toEqual([]);
    first.node.meta.owner = "different-owner";
    expect(await preview()).toContain("different-owner");
    delete first.node.meta.owner;
    inputs.sessions = { ok: false, reason: "host offline" };
    expect(await preview()).toContain("conditional · host offline");
  } finally { tree.cleanup(); }
});

test("a pending send consumes the last machine slot before there is any launch row", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    tree.run({ spec: "calendar", workers: 2 });
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const store = unwrap(runFileStore(root, deps.runner, "calendar"));
    const target = { kind: "execute", spec: "calendar", id: "1a" } as const;
    unwrap(await admitBackground(store, deps, store.read()!, target));
    const jobs = Array.from({ length: 5 }, (_, i) => agent("o" + i, "working", "other execute " + (i + 1)));
    deps.agents = () => ({ ok: true, value: jobs });
    tree.run({ spec: "calendar", workers: 1 });
    expect(await crewPreview(root, "calendar", deps, calendar().inputs)).toContain("crew capacity reached");
    tree.run({ spec: "calendar", workers: 2 });
    const file = join(root, ".git/spec-board/crew/reservations.json");
    const before = readFileSync(file);
    const answer = await crewPreview(root, "calendar", deps, calendar().inputs);
    expect(answer).toContain("Crew picks none");
    expect(answer).toContain("assigned 1a");
    expect(answer).toContain("0 machine");
    expect(answer).toContain("eligible 8b");
    expect(answer).toContain("other execute 5");
    expect(readFileSync(file)).toEqual(before);
    expect(await admitBackground(store, deps, store.read()!, { ...target, id: "8b" }))
      .toMatchObject({ ok: false, reason: expect.stringContaining("machine capacity reached") });
    const queue = join(root, "machine", "slot-queue.json");
    const waiting = readFileSync(queue);
    const preview = await crewPreview(root, "calendar", deps, calendar().inputs);
    expect(preview).toContain("6 of 6 busy");
    expect(preview).toContain("queue position 1");
    expect(readFileSync(queue)).toEqual(waiting);
    expect(readFileSync(file)).toEqual(before);
  } finally { tree.cleanup(); }
});
