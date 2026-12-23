import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { parseRunFile, transferOwner } from "../crew/run-state";
import { expandNamedTick } from "../crew/short-command";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { boardInputs, readyRow, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, OWN, tickPorts } from "./crew-tick-fast";
import { phaseDoc, task } from "./record-factories";
import { planned, SPEC } from "./release-world";

let tree: ReturnType<typeof crewTree>;
beforeEach(() => { tree = crewTree(); });
afterEach(() => tree.cleanup());

const reader = (text = "Build the reader", rest: Partial<PhaseDoc> = {}) => phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text })], ...rest });
const page = phaseDoc({ id: "14", pr: "C", tasks: [task({ id: "14.1", text: "Test it with Playwright on the remote sandbox" })] });
const shown = (text: string) => /Read before it starts: alpha (.*?)\. A check/.exec(text)?.[1];
const codeIn = (text: string) => /--inspected (\w+)/.exec(text)?.[1] ?? "none";

async function tick(phases: PhaseDoc[], ...args: string[]) {
  const { world: { plans: _needsGit, ...world }, phaseTasks } = planned(phases);
  const ready = phases.map(({ id, pr }) => readyRow({ spec: SPEC, phase: id, prGroup: pr }));
  const { fake, calls } = tickPorts({ ...world, phaseTasks, ready }, []);
  const root = realpathSync(tree.root);
  const text = await crewTick(root, ["--spec", SPEC, ...args], fastCrewDeps(root, { env }), fake);
  return { text, launched: calls.launched };
}

test("a plan that names no release starts at once, and finishing a task is not a change", async () => {
  tree.run({ spec: SPEC, workers: 2 });
  const two = (done: boolean) => ({ ...page, tasks: [{ ...page.tasks[0]!, done }, task({ id: "14.2", text: "Add the filter" })] });
  expect((await tick([reader(), two(false)], "--no-launch")).text).not.toContain("Read before");
  const next = await tick([reader(), two(true)]);
  expect(next.text).not.toContain("Read before");
  expect(next.launched).toEqual(["alpha 11", "alpha 14"]);
});

test("changed wording holds that phase in the same tick, until the overseer accepts exactly what it read", async () => {
  tree.run({ spec: SPEC, workers: 2 });
  await tick([reader(), page], "--no-launch");
  const changed = [reader("Check the reader on the live site"), page];
  const { text, launched } = await tick(changed);
  expect(shown(text)).toBe("11: 11.1 Check the reader on the live site");
  expect(launched).toEqual(["alpha 14"]);
  tree.run({ spec: SPEC, workers: 2 });
  await tick([reader(), page], "--no-launch");
  const held = await tick(changed, "--no-launch");
  // Time alone accepts nothing, and neither does a code for an earlier wording.
  expect(shown((await tick(changed, "--no-launch")).text)).toBe(shown(held.text));
  const again = [reader("Check the reader after the switch"), page];
  const stale = await tick(again, "--inspected", codeIn(held.text));
  expect(stale.text).toContain("no longer matches");
  expect(stale.launched).toEqual(["alpha 14"]);
  tree.run({ spec: SPEC, workers: 2 });
  await tick([reader(), page], "--no-launch");
  const accepted = await tick(changed, "--inspected", codeIn((await tick(changed, "--no-launch")).text));
  expect(accepted.text).not.toContain("Read before");
  expect(accepted.launched).toEqual(["alpha 11", "alpha 14"]);
});

test("a changed wait or release counts, and undoing the change needs no reading", async () => {
  tree.run({ spec: SPEC });
  await tick([reader(), page], "--no-launch");
  expect(shown((await tick([reader(undefined, { sameFilesAs: ["14"] }), page], "--no-launch")).text)).toBe("11: same-files-as 14");
  expect(shown((await tick([reader(undefined, { pr: "C" }), page], "--no-launch")).text)).toBe("11: ships in C");
  expect(shown((await tick([reader(), page, phaseDoc({ id: "15", pr: "C", tasks: [task({ id: "15.1", text: "More" })] })], "--no-launch")).text)).toContain("15: ships in C; 15.1 More");
  expect((await tick([reader(), page], "--no-launch")).text).not.toContain("Read before");
});

test("a first or taken-over run asks only about open work that names a release and doesn't wait for one yet", async () => {
  const path = tree.run({ spec: SPEC, workers: 3 });
  const check = phaseDoc({ id: "11a", code: false, needsMerged: ["11"], tasks: [task({ id: "11.2", text: "Read the installed version" })] });
  const phases = [reader("Verify on production after the PR merges"), check, page];
  const { text, launched } = await tick(phases);
  expect(shown(text)).toBe("11: 11.1 Verify on production after the PR merges");
  expect(launched).toEqual(["alpha 14"]);
  tree.run({ spec: SPEC, workers: 3 });
  const code = codeIn((await tick(phases, "--no-launch")).text);
  expect((await tick(phases, "--no-launch", "--inspected", code)).text).not.toContain("Read before");
  await Bun.write(path, transferOwner(readFileSync(path, "utf8"), OWN, "mac")!);
  expect(shown((await tick(phases, "--no-launch")).text)).toBe(shown(text));
  expect(shown((await tick(phases, "--no-launch")).text)).toBe(shown(text));
});

test("a targeted launch can't go around the reading", async () => {
  const path = tree.run({ spec: SPEC });
  const root = realpathSync(tree.root);
  const { plans, world } = planned([reader("Verify on production after the PR merges")]);
  const state = world.states!.get(SPEC)!;
  const board = boardInputs([specFixture(SPEC, { phases: state.phases })], { sessions: { ok: true, value: [] }, plans });
  const deps = fastCrewDeps(root, { env, observeBoard: async () => ({ ok: true, value: board }), machine: { automatic: true, host: "mac", directory: () => root + "/machine" } });
  const place = async () => { throw Error("placed"); };
  expect(await crewLaunch(root, ["execute", SPEC, "11", "--note", "go"], deps, place)).toContain("not read since it changed: 11.1 Verify on production");
  expect(parseRunFile(readFileSync(path, "utf8")).launched).toEqual([]);
});

test("the short tick form carries the code", () => {
  expect(expandNamedTick(["crew", "tick", SPEC, "--inspected", "ab12", "--controller", "c"])).toEqual(["crew", "tick", "--spec", SPEC, "--inspected", "ab12", "--controller", "c"]);
});
