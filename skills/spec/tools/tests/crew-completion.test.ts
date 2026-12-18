import { readyRow } from "./board-factories";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { parseRunFile } from "../crew/run-state";
import { planSourceOf } from "../plan/read-plans";
import { questionDocPath, prDocPath } from "../plan/kinds";
import { specLayout } from "../pr/groups";
import { dropEntry, outboxDir, queueIntent } from "../record/outbox";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task, prDoc } from "./record-factories";

const complete = phaseDoc({ code: false, tasks: [task({ done: true })] });
const docs = joinedDocs("alpha", [complete], { layout: 4 });

function fixture() {
  const tree = crewTree();
  const path = tree.run({ spec: "alpha" });
  const deps = fastCrewDeps(tree.root, { env });
  async function tick(input: Record<string, unknown>, live = true) {
    const plans = planSourceOf({ kind: "read", view: viewOf(input), live });
    const state = plans.state({ name: "alpha", dir: tree.root });
    const { fake } = tickPorts({ states: new Map([["alpha", state]]), plans,
      layouts: new Map([["alpha", specLayout(state)]]) }, []);
    await crewTick(tree.root, ["--spec", "alpha", "--no-launch"], deps, fake);
    return parseRunFile(readFileSync(path, "utf8")).state;
  }
  return { tree, tick };
}

test("a visible finished subset cannot end a named run", async () => {
  const { tree, tick } = fixture();
  try {
    expect(await tick(joinedDocs("alpha", [complete], { phases: ["1", "2"] }))).toBe("running");
    expect(await tick(docs, false)).toBe("running");
    const path = questionDocPath("alpha", "q1");
    expect(await tick({ ...docs, [path]: {} })).toBe("running");
    expect(await tick({ ...docs, [path]: questionDoc({ about: "alpha#1" }) })).toBe("running");
    expect(await tick({ ...docs, [path]: questionDoc({ about: "alpha#2", answer: { by: "me", at: "now", text: "yes" } }) })).toBe("running");
    expect(await tick(docs)).toBe("finished");
  } finally { tree.cleanup(); }
});

test("even a visible completed phase waits for its own queued write to reach origin", async () => {
  const { tree, tick } = fixture();
  try {
    const dir = outboxDir(join(tree.root, ".git"));
    const queue = (spec: string) => queueIntent(dir, { session: "worker", command: "tick", args: { spec } }, new Date());
    queue("beta");
    const pending = queue("alpha");
    expect(await tick(docs)).toBe("running");
    dropEntry(dir, pending);
    expect(await tick(docs)).toBe("finished");
  } finally { tree.cleanup(); }
});

test("delivery must be confirmed even without a pending marker", async () => {
  const { tree, tick } = fixture();
  try {
    const code = joinedDocs("alpha", [{ ...complete, code: true }], { layout: 4 });
    const pr = prDoc({ group: "default", branch: "feat/alpha", number: 7, state: "open" });
    const path = prDocPath("alpha", "default");
    expect(await tick(code)).toBe("running");
    expect(await tick({ ...code, [path]: pr })).toBe("running");
    expect(await tick({ ...code, [path]: { ...pr, state: "merged" } })).toBe("finished");
  } finally { tree.cleanup(); }
});

test("an incomplete joined plan cannot start its dependent, independent work still launches", async () => {
  const tree = crewTree();
  try {
    tree.run({ workers: 1 });
    const view = viewOf({
      ...joinedDocs("alpha", [phaseDoc()], { phases: ["1", "2"] }),
      ...joinedDocs("beta", [phaseDoc()]),
    });
    const plans = planSourceOf({ kind: "read", view, live: true });
    const { fake, calls } = tickPorts({ plans, ready: ["alpha", "beta"].map(spec => readyRow({ spec, phase: "1" })) }, []);
    await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["beta 1"]);
  } finally { tree.cleanup(); }
});
