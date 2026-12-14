import { expect, test } from "bun:test";
import { selectedChoice, selectedTarget } from "../launch/selected-choice";

const line = '2. beta 2a — "Work 42 --host claude" · "/work/2"';
const menu = 'Next sessions\n1. alpha 1 — "First" · "/work/1"\n' + line + "\nChoose rows to launch.";
const beta = { spec: "beta", phase: "2a", cwd: "/work/2" };

test("the literal displayed row cannot change the target or supply a host from its title", () => {
  expect(selectedChoice(["next", line])).toMatchObject({ numbers: ["2"], paste: line, host: undefined });
  for (const answer of [line, line + " --host codex", "start 1 and 2", "2 1 --host codex", "2"])
    expect(selectedTarget(answer, menu, "2", beta)).toBeTrue();
  for (const answer of ["go", "yes", "1", line + " --host claude", line.replace("42", "41"), "start 2 and 2", "2 --bg"])
    expect(selectedTarget(answer, menu, "2", beta)).toBeFalse();
  for (const change of [{ spec: "alpha" }, { phase: "2" }, { cwd: "/work/other" }])
    expect(selectedTarget("2", menu, "2", { ...beta, ...change })).toBeFalse();
});

test("only a scoped answer can default to row one", () => {
  for (const word of ["go", "Yes", "yes", "GO"]) expect(selectedChoice(["next", word])?.numbers).toEqual(["1"]);
  for (const word of ["yes please", "go publish", "1\n2", "2. changed\n3. more", "1 1", "--host", "all"])
    expect(selectedChoice(["next", word])).toBeUndefined();
});
