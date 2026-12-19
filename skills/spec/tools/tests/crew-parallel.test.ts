import { expect, test } from "bun:test";
import { readFileSync, realpathSync, watch } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { parseRunFile } from "../crew/run-state";
import { readReservations } from "../crew/machine-participants";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { offer, world } from "./crew-tick-fixture";

test("refill prepares distinct lanes up to capacity and reports them in priority order", async () => {
  const tree = crewTree();
  const resume = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const preparing: string[] = [];
  const { fake } = tickPorts(world(offer("one"), offer("one", "2"), offer("two"), offer("three")), []);
  const start = fake.launch;
  fake.launch = async request => {
    preparing.push(request.spec);
    if (request.spec === "one") await resume.promise;
    else second.resolve();
    return start(request);
  };
  tree.run({ workers: 2 });
  const tick = crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
  try {
    await second.promise;
    expect(preparing).toEqual(["one", "two"]);
  } finally { resume.resolve(); await tick; tree.cleanup(); }
  expect(await tick).toMatch(/one execute 1[\s\S]*two execute 1/);
});

test.each(["one", "two"])("a delayed %s placement never discards the other receipt", async slow => {
  const tree = crewTree();
  const file = tree.run({ workers: 2 });
  const root = realpathSync(tree.root);
  const names = ["one", "two"];
  const fast = names.find(n => n !== slow)!;
  const resume = Promise.withResolvers<void>();
  const deps = fastCrewDeps(root, { env, claude: names.map(name =>
    [["claude", "--bg", "-n", name + " execute 1"], { stdout: "backgrounded · job-" + name + " · " + name + " execute 1" }]),
    place: async spec => {
      if (spec === slow) await resume.promise;
      return { ok: true, value: { kind: "found", path: "/trees/" + spec, branch: "feat/" + spec } };
    },
  });
  const { fake } = tickPorts(world(...names.map(name => offer(name))), []);
  const read = () => parseRunFile(readFileSync(file, "utf8")).launched.map(r => r.id);
  const durable = Promise.withResolvers<void>();
  const watcher = watch(join(root, ".git/spec-board/crew"), () => {
    if (read().length) durable.resolve();
  });
  const pending = dispatchLegacy(root, ["crew", "tick"], deps.runner, () =>
    crewTick(root, [], deps, { world: fake.world, agents: fake.agents }));
  try {
    try {
      await Promise.race([durable.promise, pending]);
      expect(read()).toEqual(["job-" + fast]);
    } finally { watcher.close(); resume.resolve(); await pending; }
    expect(await pending).toContain("2 launched");
    expect(read().sort()).toEqual(["job-one", "job-two"]);
    expect(readReservations(join(root, ".git"))).toMatchObject([{ backgroundId: "job-one" }, { backgroundId: "job-two" }]);
    expect(deps.runner.calls.filter(a => a[1] === "--bg")).toHaveLength(2);
  } finally { tree.cleanup(); }
});
