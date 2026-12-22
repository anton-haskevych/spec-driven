import { specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { readReservations } from "../crew/machine-participants";
import { afterEach, describe, expect, test } from "bun:test";
import { crewTick } from "../commands/crew/tick";
import type { CloseOut } from "../crew/close-out";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";

const AGAIN = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
const others = (count: number) => Array.from({ length: count }, (_, index) => agent(`o${index}`, "working", `other execute ${index + 1}`));

describe("crew tick under the machine limit", () => {
  let tree: ReturnType<typeof crewTree>;
  afterEach(() => tree?.cleanup());

  test.each([5, 6])("a stale full tick roster yields to %i current executions at reservation", async busy => {
    tree = crewTree();
    tree.run();
    const root = realpathSync(tree.root);
    const ready = [readyRow({ spec: "alpha", phase: "1" })];
    const { fake } = tickPorts({ ready }, others(6));
    let placements = 0;
    const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
      agents: () => ({ ok: true, value: others(busy) }),
      place: async () => {
        placements++;
        return { ok: true, value: { kind: "busy", path: "/lane", branch: "b", holder: "another worker" } };
      },
    });
    const report = await crewTick(root, [], deps, { world: fake.world, agents: fake.agents });
    expect(placements, report).toBe(busy === 5 ? 1 : 0);
    expect(readReservations(join(root, ".git"))).toEqual([]);
  });

  test("a relaunch is submitted for fresh admission even when the tick estimate is full", async () => {
    tree = crewTree();
    tree.run({ workers: 2, launched: [{ id: "a1", title: "checkout execute 3", at: "t0" }] });
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "billing", phase: "1" })], states: new Map([["checkout", specFixture("checkout", { phases: [phaseState({ id: "3" })] }).state]]) },
      [agent("a1", "done", "checkout execute 3"), ...others(6)]);
    await crewTick(tree.root, [], fastCrewDeps(tree.root, { env, agents: fake.agents }), fake);
    expect(calls.launched).toEqual(["checkout 3", "billing 1"]);
  });

  test("an old launch row takes a slot and its lane only while its worker may still run", async () => {
    tree = crewTree();
    const old = "2026-10-01T10:00:00Z";
    tree.run({ launched: [{ id: "a1", title: "alpha execute 1", at: old }] });
    tree.run({ spec: "beta", launched: [{ id: "b1", title: "beta execute 1", at: old }] });
    const root = realpathSync(tree.root);
    const ready = [readyRow({ spec: "alpha", phase: "2" }), readyRow({ spec: "beta", phase: "2" }), readyRow({ spec: "gamma", phase: "1" })];
    const tick = async (...running: string[]) => {
      const roster = running.map(id => agent(id, "blocked", id === "a1" ? "alpha execute 1" : "beta execute 1"));
      const { fake, calls } = tickPorts({ ready }, roster);
      const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
        agents: () => ({ ok: true, value: roster }) });
      const report = await crewTick(root, [], deps, { ...fake, overseen: () => ({ ok: true, value: [] }) });
      return { launched: calls.launched, report };
    };
    expect((await tick("a1")).launched, "a worker waiting on a prompt keeps the only slot").toEqual([]);
    const freed = await tick("b1");
    expect(freed.launched, freed.report).toEqual(["alpha 2"]);
    tree.run({ launched: [{ id: "a1", title: "alpha execute 1", at: old }], workers: 3 });
    expect((await tick("b1")).launched).toEqual(["alpha 2", "gamma 1"]);
    expect((await tick()).launched).toEqual(["alpha 2", "beta 2", "gamma 1"]);
  });
});
