import { realpathSync } from "node:fs";
import { join } from "node:path";
import { readReservations } from "../crew/machine-participants";
import { afterEach, describe, expect, test } from "bun:test";
import { crewTick } from "../commands/crew/tick";
import type { CloseOut } from "../crew/close-out";
import { findCrewLine } from "../crew/crew-line";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";

const AGAIN = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
const crewOk = (line: string): CloseOut => ({ kind: "ok", report: line, crewLine: findCrewLine(line) });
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
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "billing", phase: "1" })] }, [agent("a1", "done", "checkout execute 3"), ...others(6)], { a1: crewOk(AGAIN) });
    await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["checkout 3", "billing 1"]);
  });
});
