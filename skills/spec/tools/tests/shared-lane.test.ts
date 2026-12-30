import { expect, test } from "bun:test";
import type { SpecState } from "../core/spec-state";
import { sharedLaneProblem } from "../crew/shared-lane";
import { specLayout } from "../pr/groups";
import { readyRow } from "./board-factories";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { task } from "./record-factories";
import type { OriginTips } from "../crew/origin-branches";
import { stubRunner } from "./stub-runner";

const lanePhase = (id: string, pr: string) => phaseState({ id, edges: phaseEdges({ declared: true, pr }) });
function lanes(spec: string, phases: ReturnType<typeof lanePhase>[]) {
  const state: SpecState = { spec: { name: spec, dir: `/specs/${spec}` }, hasProgress: true, phases };
  return { states: new Map([[spec, state]]), layouts: new Map([[spec, specLayout(state, { cutFrom: "c0ffee", shipAlone: [] })]]) };
}

test("a completed shared-file phase needs a clean published lane containing the recorded work", () => {
  const first = { ...lanePhase("1", "A"), done: true };
  const second = lanePhase("2", "A");
  second.edges.sameFilesAs = ["1"];
  const row = readyRow({ phase: "2", prGroup: "A", target: { workspace: "/wt" } });
  const head = "b".repeat(40), base = "c".repeat(40), recorded = "a".repeat(40);
  const world = {
    ...lanes("alpha", [first, second]), claims: [],
    joinedActivity: new Map([["alpha#1", { tickedIn: ["/wt"], wipIn: [], built: { prGroup: "A", prNotOpened: false } }]]),
    phaseTasks: () => [task({ done: true, evidence: recorded + " on origin/feat/alpha-pr-a" })],
  };
  const refs = head + "\trefs/heads/feat/alpha-pr-a\n" + base + "\trefs/heads/feat/alpha";
  const git = (output = refs, dirty = "", missing = "") => stubRunner([
    [["git", "--no-optional-locks", "status"], { stdout: dirty }],
    [["git", "branch"], { stdout: "feat/alpha-pr-a" }],
    [["git", "rev-parse"], { stdout: head }],
    [["git", "ls-remote"], { stdout: output }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", head, base], { code: missing === head ? 1 : 0 }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", recorded, head], { code: missing === recorded ? 1 : 0 }],
  ]);
  expect(sharedLaneProblem(row, world, git())).toBeUndefined();
  for (const runner of [git(""), git(refs, "?? notes"), git(refs.replace(head, base)), git(refs, "", head),
    git(refs, "", recorded), git(refs + "\n" + base + "\trefs/spec-claims/alpha/1")])
    expect(sharedLaneProblem(row, world, runner)).toBeTruthy();
  const claims = [heldClaim("unknown", { spec: "alpha", phase: "1", workspace: "/wt" })];
  expect(sharedLaneProblem(row, { ...world, claims }, git())).toBeTruthy();
  expect(sharedLaneProblem(row, { ...world, joinedActivity: new Map() }, git(""))).toBeUndefined();
});

test("a lane that nobody published starts from the feature branch, and a list that nobody has holds it", () => {
  const phases = [{ ...lanePhase("1", "A"), done: true }, lanePhase("2", "B")];
  phases[1]!.edges.sameFilesAs = ["1"];
  const row = readyRow({ phase: "2", prGroup: "B", target: { workspace: "/new" } });
  const base = "c".repeat(40), first = "b".repeat(40), recorded = "a".repeat(40);
  const runner = stubRunner([
    [["git", "--no-optional-locks", "status"], {}],
    [["git", "branch"], { stdout: "feat/alpha-pr-b" }],
    [["git", "rev-parse"], { stdout: base }],
    [["git", "--no-replace-objects", "merge-base"], {}],
  ]);
  const problem = (tips: ReturnType<OriginTips["tips"]>) => sharedLaneProblem(row, {
    ...lanes("alpha", phases), claims: [], phaseTasks: () => [task({ done: true, evidence: recorded + " on origin/feat/alpha-pr-a" })],
    joinedActivity: new Map([["alpha#1", { tickedIn: [], wipIn: [], built: { prGroup: "A", prNotOpened: false } }]]),
    origin: { tips: () => tips, tip: () => { throw Error("not asked"); } },
  }, runner);
  const listed = new Map([["refs/heads/feat/alpha", base], ["refs/heads/feat/alpha-pr-a", first]]);
  expect(problem({ ok: true, value: listed })).toBeUndefined();
  expect(problem({ ok: false, reason: "not listed yet" })).toBe("cannot verify published shared branches (not listed yet)");
  expect(problem({ ok: true, value: new Map([...listed, ["refs/spec-claims/alpha/1", base]]) })).toContain("shared claim");
});
