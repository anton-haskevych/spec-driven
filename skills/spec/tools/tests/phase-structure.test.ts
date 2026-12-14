import { expect, test } from "bun:test";
import { parseCoordinationRequest, runCoordinationRequest } from "../runtime/codex/coordination-request";
import { structureEdit, validNativeRequest } from "../runtime/codex/phase-structure";
import { LOCAL_CODEX } from "../hooks/codex-scope";

const add = ["phase", "add", "alpha", "Review", "--after", "1", "--needs", "1,2b", "--pr", "C",
  "--task", "Read the proposal", "--task", "Write findings"];
const set = ["phase", "set", "alpha", "2b", "--title", "Build", "--outcome", "Ship.", "--pr", "none", "--needs", "1",
  "--needs-deployed", "1", "--same-files-as", "none"];
const split = ["phase", "split", "alpha", "2", "Build", "Review", "--items", "b:1,3 c:2"];
const tasks = ["phase", "task", "alpha", "2", "--add", "Build", "--add", "Review the work"];
const move = ["phase", "move", "alpha", "2.2", "2.1", "--to", "3", "--from", "2"];

test("phase requests preserve the exact argument list and map to the typed joined operations", () => {
  expect(structureEdit(add)).toEqual({ command: "add", intent: { spec: "alpha", title: "Review", after: "1",
    edges: { needs: ["1", "2b"], pr: "C" }, tasks: ["Read the proposal", "Write findings"] } });
  expect(structureEdit(set)).toEqual({ command: "set", intent: { spec: "alpha", phase: "2b", fields: {
    title: "Build", outcome: "Ship.", pr: null, needs: ["1"], needsDeployed: ["1"], sameFilesAs: [],
  } } });
  const assignment = { command: "split" as const, intent: { spec: "alpha", id: "2", titles: ["Build", "Review"], items: [[1, 3], [2]] } };
  expect(structureEdit(split)).toEqual(assignment);
  expect(structureEdit([...split.slice(0, -1), "b:1,3", "--items", "c:2"])).toEqual(assignment);
  expect(structureEdit(split.slice(0, 5))).toEqual({ command: "split", intent: { spec: "alpha", id: "2", titles: ["Build"], items: [[]] } });
  expect(structureEdit(tasks)).toEqual({ command: "task", intent: { spec: "alpha", phase: "2", action: "add",
    texts: ["Build", "Review the work"] } });
  expect(structureEdit(move)).toEqual({ command: "move", intent: { spec: "alpha", tasks: ["2.2", "2.1"], to: "3", from: "2" } });
  expect(structureEdit(move.slice(0, -2))).toEqual({ command: "move", intent: { spec: "alpha", tasks: ["2.2", "2.1"], to: "3" } });
  for (const args of [add, set, split, tasks, move, ["phase", "set", "alpha", "2b", "--gate", "outward"]]) {
    const request = { action: "phase", spec: "alpha", args } as const;
    expect(parseCoordinationRequest(args)).toEqual({ kind: "board", stage: "question", request });
    expect(validNativeRequest(request)).toBeTrue();
    for (const patch of [{ action: "set" }, { spec: "beta" }, { approved: true }, { generation: "fake" }, { expectedTip: "a".repeat(40) }])
      expect(validNativeRequest({ ...request, ...patch })).toBeFalse();
  }
});

test("malformed phase selectors, authority, mixed gates and ambiguous replacement lists stop before discovery", async () => {
  let reads = 0;
  const forbidden = async (): Promise<never> => { reads++; throw Error("unexpected discovery"); };
  for (const args of [
    ["phase", "add", "../alpha", "x"], ["phase", "set", "alpha", "2"], ["phase", "split", "alpha", "2"],
    split.slice(0, -1), split.with(3, "Phase 2"), split.with(4, "--approved"), [...split, "--actor", "other"],
    tasks.slice(0, 4), tasks.slice(0, -1), tasks.with(-1, "Build"), tasks.with(5, ""), tasks.with(4, "--edit"),
    tasks.with(-1, "--approved"), [...tasks, "--file", "draft"], [...tasks, "--actor", "other"],
    move.with(3, "#1"), move.with(3, "2.1"), move.with(6, "2"), move.with(5, "--action"), move.slice(0, -1),
    [...move, "--to", "4"], [...move, "--from", "1"], [...move.slice(0, 5), "--to=1", "--to=2"],
    ...["a:1", "b:0", "b:1,1", "b:1 c:1", "b:9007199254740992", "d:1", "b:1 trailing"].map(value => split.with(-1, value)),
    ["phase", "set", "alpha", "Phase 2", "--title", "Build"], ["phase", "add", "alpha", "Build", "--code", "yes"],
    ["phase", "set", "alpha", "2", "--gate", "none"], ["phase", "set", "alpha", "2", "--gate", "reviewed"],
    [...set, "--gate", "design"], [...set, "--title", "Different"], [...set, "--approved", "yes"], [...add, "--generation", "fake"],
    [...add, "--task", "one\ntwo"], [...add, "--after", "1"], [...add, "--code", "false"], [...add, "--file", "mine.md"],
    ...["3,3", "1,,2", "2,", "other#2", "", "phase-1", "none,2", "all"].map(ref => ["phase", "set", "alpha", "2", "--needs", ref]),
  ]) {
    expect(structureEdit(args)).toBeUndefined();
    expect((await runCoordinationRequest(args, { codex: { source: LOCAL_CODEX, request: forbidden }, claude: { run: forbidden } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});
