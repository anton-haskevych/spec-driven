import { crewWait } from "../commands/crew/wait";
import { fakeClock } from "./fake-clock";
import { controllerToken, transferOwner, withLaunched } from "../crew/run-state";
import { ownerPending } from "../crew/decisions";
import { crewRuntime } from "../commands/crew/runtime";
import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { withControl } from "../commands/crew/controller";
import { parkedPhases } from "../crew/managed-tick-picks";
import { crewTick, scheduleCrew } from "../commands/crew/tick";
import { runFileStore } from "../crew/deps";
import { activeGrant, issueGrant } from "../crew/run-authority";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, OWN, tickPorts } from "./crew-tick-fast";
import { lanes, offer, unwrap, world } from "./crew-tick-fixture";
import { questionDoc } from "./record-factories";

test("a parked phase holds what waits for it and nothing else", () => {
  const parked = (about: string, answer?: { text: string }) => {
    const question = { ...questionDoc({ about }), spec: "alpha", version: "v1", ...(answer && { answer: { ...questionDoc().answer!, ...answer } }) };
    return [...parkedPhases({ ...lanes(), questions: [question] })].length;
  };
  // Phase 4 needs 1a.
  expect([parked("alpha#1a"), parked("alpha#4"), parked("alpha#1a", { text: "yes" })]).toEqual([2, 1, 0]);
});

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
    expect(result).toMatchObject({ kind: "scheduled", pending: [q], questions: [], complete: false });
    expect(ownerPending(store.read()!)).toBeTrue();
    const args = [...(spec ? ["--spec", spec] : []), "--controller", controllerToken(text)];
    const owner = fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: OWN } });
    const observed = tickPorts({ questions: [q] }, []).fake;
    expect(await crewTick(root, args, owner, observed)).toContain("Decide:");
    expect(ownerPending(store.read()!)).toBeFalse();
    if (!named) {
      await scheduleCrew(root, [], deps, { ...observed, world: async () => ({ ok: false, reason: "no origin" }) });
      expect(ownerPending(store.read()!)).toBeTrue();
      expect(await crewTick(root, args, owner, observed)).not.toContain("Decide:");
      return;
    }
    const clock = fakeClock();
    const sleep = clock.sleep;
    clock.sleep = async ms => {
      await sleep(ms);
      const current = store.read()!;
      if (clock.sleeps.length === 1) {
        await withControl(store, current, undefined, () => store.write(withLaunched(current, [{ id: "new", title: "alpha execute 3", at: "t" }])));
      } else {
        q.version = "v2";
        await scheduleCrew(root, args, deps, observed);
      }
    };
    const notice = await crewWait(root, ["--controller", controllerToken(text), "--timeout", "1m"], { ...owner, clock });
    expect(notice).toContain("Pending crew decisions");
    expect(clock.sleeps).toHaveLength(2);
    expect(ownerPending(store.read()!)).toBeTrue();
  } finally { tree.cleanup(); }
});
