import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { participant } from "../crew/machine-participants";
import { crewTick } from "../commands/crew/tick";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { crewLaunch } from "../commands/crew/launch";
import { newRunFile } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-reservation-race-"); });
afterEach(() => tree.cleanup());

test("a lost babysitter dispatch occupies its own cap across manual retries", async () => {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: "o1", runner: "anton", started: "then",
    caps: { workers: 2, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env: { CLAUDE_CODE_SESSION_ID: "o1" }, claude: [[["claude", "--bg"], { code: 1, stderr: "lost" }]] });
  const placed: string[] = [];
  const launch = (group: string) => crewLaunch(tree.root, ["babysit", "alpha", group, "hold"], deps, async () => {
    placed.push(group);
    return { ok: true, value: { kind: "found", path: join(tree.root, group), branch: "feat/alpha-pr-" + group } };
  });
  expect(await launch("A")).toContain("unconfirmed");
  expect(await launch("B")).toContain("crew capacity reached");
  expect(placed).toEqual(["A"]);
});

test("the background babysitter closes and stops only the assigned job", async () => {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: OWN, runner: "anton", started: "then",
    caps: { workers: 1, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env, claude: [[["claude", "--bg"], { stdout: "backgrounded · j1 · alpha babysit A" }]] });
  const cwd = join(tree.root, "review");
  const place = async () => ({ ok: true as const, value: { kind: "found" as const, path: cwd, branch: "feat/alpha-pr-a" } });
  const launch = (id: string) => crewLaunch(tree.root, ["babysit", "alpha", id, "hold"], deps, place);
  expect(await launch("A")).toContain("Launched:");
  expect(await launch("B")).toContain("crew capacity reached");
  const job = agent("j1", "done", "alpha babysit A");
  const { fake, calls } = tickPorts({}, [job]);
  deps.agents = fake.agents;
  expect(await crewTick(tree.root, ["--no-launch"], deps, fake)).toContain("1 closed out");
  expect(calls.stopped).toEqual([]);
  expect(participant(realpathSync(join(tree.root, ".git")))?.workers).toEqual([]);
});
