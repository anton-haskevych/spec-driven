import { afterEach, expect, test } from "bun:test";
import { cloudBoard } from "../commands/crew/cloud-board";
import type { Worker } from "../crew/rules/crews";
import { readJoinedPlan } from "../plan/state-source";
import { refusingWriter } from "../plan/phase-writer";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

// The gates of a cloud worker's phase: no commit of it can give an approval, so its crew ticks what is given already.

let tree: Tree | undefined;
afterEach(() => { tree?.cleanup(); tree = undefined; });
const worker: Worker = { id: "1a2b3c4d-0", project: "p", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 0, state: "started", session: "cloud-1a2b3c4d", cloud: { branch: "cloud/alpha-2-1a2b3c4d" } };

function board({ passes = "", answered = false, inWorkersFolder = "" }: { passes?: string; answered?: boolean; inWorkersFolder?: string } = {}) {
  tree?.cleanup();
  tree = createTree("cloud-board-");
  const settings = (kinds: string) => `---\ncrew:\n  self-approve: [${kinds}]\n---\n`;
  tree.write("main/docs/specs/_playbook/settings.md", settings(passes));
  tree.write("lane/docs/specs/_playbook/settings.md", settings(inWorkersFolder));
  const docs = joinedDocs("alpha", [phaseDoc({ id: "2", gate: "design", tasks: [task({ id: "2.1", done: true }), task({ id: "2.2", text: "Gate: design agreed", gate: true })] })]);
  const question = questionDoc({ id: "q1", about: "alpha#2:2.2", kind: "gate", answer: { text: "go", by: "Anton", at: "T1" } });
  const plan = readJoinedPlan(viewOf({ ...docs, ...(answered && { "specs/alpha/questions/q1.json": question }) }), "alpha"), did: string[] = [], said: string[] = [];
  const main = `${tree.root}/main`;
  const ports = cloudBoard({ deps: { runner: stubRunner([]), now: () => new Date("2026-12-24T10:00:00Z") }, planOf: () => plan, boardSeen: () => undefined, changes: () => undefined, mainFolder: () => main, report: (_, line) => void said.push(line), writerFor: () => ({ ...refusingWriter(""),
    tick: ({ selector, evidence }) => { did.push(`tick ${selector} ${evidence ?? "its answer"}`); return { kind: "saved", line: "" }; },
    park: ({ question: text }) => { did.push(`ask ${text}`); return { kind: "saved", line: "" }; } }) });
  return { did, said, deliver: async () => { await ports.passGates(worker); await ports.askApproval(worker); } };
}

test("a gate that the project passes by itself is ticked with its evidence, and nobody is asked", async () => {
  const f = board({ passes: "design" });
  await f.deliver();
  expect(f.did).toContain("tick 2.2 self-approved per docs/specs/_playbook/settings.md crew.self-approve, 2026-12-24");
  expect(f.said).toEqual(['Say if wrong: 2.2 "Gate: design agreed" self-approved (crew.self-approve)']);
});

test("a gate is asked of a person when the project names another kind, or only the worker's own branch does", async () => {
  for (const f of [board({ passes: "outward" }), board({ inWorkersFolder: "design" })]) {
    await f.deliver();
    expect(f.did).toEqual(["ask Gate: design agreed"]);
  }
});

test("an approval that was given is ticked with its answer", async () => {
  const f = board({ answered: true });
  await f.deliver();
  expect([f.did[0], f.said]).toEqual(["tick 2.2 its answer", []]);
});
