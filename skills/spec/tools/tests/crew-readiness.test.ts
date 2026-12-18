import { expect, test } from "bun:test";
import { readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildBoard } from "../board/lanes";
import { crewPreview } from "../commands/crew/readiness";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { specLayout } from "../pr/groups";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { phaseEdges, phaseState } from "./factories";

function calendar() {
  const fixture = specFixture("calendar", { phases: ["8b", "1a"].map(id =>
    phaseState({ id, edges: phaseEdges({ declared: true, pr: id === "8b" ? "H" : "C" }) })) });
  fixture.state.preferredOrder = [["1a"]];
  fixture.node.specBranch = { cutFrom: "main", shipAlone: [] };
  const inputs = boardInputs([fixture], { sessions: { ok: true, value: [] } });
  const layouts = new Map([["calendar", specLayout(fixture.state, fixture.node.specBranch)]]);
  const ready = buildBoard(inputs, NOW).lanes.ready;
  return { inputs, world: { ...inputs, layouts, ready, sessions: { ok: true as const, value: [] } } };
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
