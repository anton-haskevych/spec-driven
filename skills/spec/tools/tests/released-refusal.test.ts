import { expect, test } from "bun:test";
import type { LaunchReleased } from "../crew/launch-released";
import { refusalFor, type CurrentWork, type WriteCommand } from "../crew/released-refusal";
import { writeCommand, writeTarget, type SavedPlans } from "../crew/write-command";
import { readJoinedPlan } from "../plan/state-source";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { ALPHA_PHASES, joinedDocs } from "./record-factories";
import { createTree } from "./tree";

const LANE = "/trees/alpha-a";
const fact = (kind: "execute" | "babysit", id: string): LaunchReleased => ({ schemaVersion: 1, launchKey: kind + id, target: { kind, spec: "alpha", id },
  run: "run.md", cwd: LANE, source: CLAUDE_CODE_SOURCE, session: "s", at: "2026-12-21T14:10:00-08:00" });
const work = (id: string, cwd = LANE, spec = "alpha"): CurrentWork => ({ spec, id, cwd });

const phase = (...ids: string[]): WriteCommand => ({ kind: "phase", spec: "alpha", ids });
const pr = (...ids: string[]): WriteCommand => ({ kind: "pr", spec: "alpha", ids });
const spec = (name?: string): WriteCommand => ({ kind: "spec", spec: name });
const folder: WriteCommand = { kind: "folder" };

const cases: [string, LaunchReleased, WriteCommand, CurrentWork[], boolean][] = [
  ["its phase", fact("execute", "4a"), phase("4A"), [], true],
  ["its phase, with newer work elsewhere", fact("execute", "4"), phase("4"), [work("5")], true],
  ["another phase", fact("execute", "4"), phase("5"), [], false],
  ["the same phase of another spec", fact("execute", "4"), { kind: "phase", spec: "beta", ids: ["4"] }, [], false],
  ["a task that lives in its phase", fact("execute", "4"), phase("5", "4"), [work("5")], true],
  ["its PR claim", fact("babysit", "B"), phase("pr-b"), [], true],
  ["an unknown phase of its spec", fact("execute", "4"), { kind: "phase", spec: "alpha" }, [], true],
  ["an unknown phase, with newer work in this folder", fact("execute", "4"), { kind: "phase", spec: "alpha" }, [work("5")], false],
  ["its PR group", fact("babysit", "B"), pr("pr-B", "4"), [], true],
  ["the PR of its phase", fact("execute", "4"), pr("pr-B", "4"), [], true],
  ["the PR of its phase, now babysitting it", fact("execute", "4"), pr("pr-B", "4"), [work("pr-B")], false],
  ["another PR group", fact("babysit", "B"), pr("pr-C", "7"), [], false],
  ["a PR nobody could identify", fact("execute", "4"), { kind: "pr" }, [], true],
  ["its spec", fact("execute", "4"), spec("alpha"), [], true],
  ["its spec, with newer work there", fact("execute", "4"), spec("alpha"), [work("5", "/elsewhere")], false],
  ["its spec, with newer work in another", fact("execute", "4"), spec("alpha"), [work("5", LANE, "beta")], true],
  ["another spec", fact("execute", "4"), spec("beta"), [], false],
  ["every spec's docs", fact("execute", "4"), spec(), [], true],
  ["its folder", fact("execute", "4"), folder, [], true],
  ["its folder, with newer work there", fact("execute", "4"), folder, [work("5")], false],
];

test.each(cases)("a closed launch and %s", (_, closed, command, current, refused) => {
  expect(!!refusalFor([{ file: "f", fact: closed }], command, current, LANE)).toBe(refused);
});

test("another folder is not its folder", () => {
  expect(refusalFor([{ file: "f", fact: fact("execute", "4") }], folder, [], "/trees/other")).toBeUndefined();
});

const none: SavedPlans = { state: () => { throw Error("no files"); }, joined: () => undefined };
const commandOf = (line: string, plans = none, branch?: string, cwd = LANE) => {
  const target = writeTarget(line.split(" "));
  return target && writeCommand(target, plans, cwd, branch);
};

test("every name of a write leads to the same work, and reads and releases lead to none", () => {
  for (const line of ["claim take alpha 1", "claim take --take-over alpha phase-1", "phase tick alpha 1 1.2 --evidence sha", "phase note alpha 1 --file n.md",
    "phase park alpha 1 why", "phase unpark alpha 1 so", "question ask alpha 1 why --recommend yes", "question answer alpha 1 so"])
    expect(commandOf(line), line).toEqual(phase("1"));
  for (const line of ["merge-back alpha --push", "publish-docs alpha", "resolve-docs alpha --push"]) expect(commandOf(line), line).toEqual(spec("alpha"));
  expect(commandOf("push")).toEqual(folder);
  for (const line of ["claim release alpha 1", "claim list", "session end", "phase set alpha 1 --pr B", "pr status alpha A", "context execute alpha 1", "question list"])
    expect(commandOf(line), line).toBeUndefined();
});

test("a tick, a question and a PR are followed to the phases they change", () => {
  const tree = createTree("write-command-");
  try {
    tree.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
    const plan = readJoinedPlan(viewOf(joinedDocs("alpha", ALPHA_PHASES)), "alpha");
    const states = ["4", "5"].map((id, i) => phaseState({ id, edges: phaseEdges({ pr: "BC"[i]! }) }));
    const plans: SavedPlans = { joined: () => plan, state: folder => ({ spec: folder, phases: states, hasProgress: true }) };
    expect(commandOf("phase tick alpha 2 3.1", plans)).toEqual(phase("2", "3"));
    expect(commandOf("question answer alpha q7 yes", plans)).toEqual({ kind: "phase", spec: "alpha" });
    expect(commandOf("pr open alpha b", plans, undefined, tree.root)).toEqual(pr("pr-B", "4"));
    expect(commandOf("pr merge 12", plans, "feat/alpha-pr-c", tree.root)).toEqual(pr("pr-C", "5"));
    expect(commandOf("pr rerun", plans, undefined, tree.root)).toEqual({ kind: "pr" });
  } finally { tree.cleanup(); }
});
