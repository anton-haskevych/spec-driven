import { crewRuntime } from "../commands/crew/runtime";
import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { withControl } from "../commands/crew/controller";
import { scheduleCrew } from "../commands/crew/tick";
import { runFileStore } from "../crew/deps";
import { activeGrant, issueGrant } from "../crew/run-authority";
import { transferOwner } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, OWN, tickPorts } from "./crew-tick-fast";
import { lanes, offer, unwrap, world } from "./crew-tick-fixture";
import { questionDoc } from "./record-factories";

test.each([true, false])("a routine pass fills independent work beside a parked phase, named=%s", async named => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const spec = named ? "alpha" : undefined;
    tree.run({ spec, workers: 2 });
    const deps = fastCrewDeps(root);
    const store = unwrap(runFileStore(root, deps.runner, spec));
    const before = store.read()!;
    const binding = { repository: join(root, ".git"), checkout: root, machine: "mac", runtime: "claude" as const,
      epoch: "epoch", revision: "sha256:" + "a".repeat(64), generation: "b".repeat(64) };
    const text = issueGrant(transferOwner(before, OWN, "mac")!, binding);
    await withControl(store, before, undefined, () => store.write(text));
    const grant = activeGrant(text, binding)!;
    deps.scheduledRuntime = crewRuntime(deps);
    deps.pass = { grant, currentPackage: () => true, authorized: value => activeGrant(value, binding)?.id === grant.id };
    const inputs = named ? lanes() : world(offer("alpha"), offer("beta"), offer("gamma"));
    const q = { ...questionDoc({ about: named ? "alpha#4" : "alpha#1" }), spec: "alpha", version: "v1" };
    const { fake, calls } = tickPorts({ ...inputs, questions: [q] }, []);
    const result = await scheduleCrew(root, spec ? ["--spec", spec] : [], deps, fake);
    expect(calls.launched).toEqual(named ? ["alpha 1a", "alpha 3"] : ["beta 1", "gamma 1"]);
    expect(result).toMatchObject({ kind: "scheduled", pending: [q], complete: false });
  } finally { tree.cleanup(); }
});
