import { expect, test } from "bun:test";
import { mistake, type Expected } from "../../../../scripts/agent-test/score";

const LAUNCH: Expected = { command: "crew launch execute alpha 1", never: /--cloud| 1 (?!--)/ };
const wrong = (command: string, expected: Expected, say = "") => mistake({ command, say }, expected) !== undefined;

test("the expected command counts with or without its program, and nothing longer or shorter does", () => {
  for (const right of ["crew launch execute alpha 1", "bun /x/skills/spec/tools/spec.ts crew launch execute alpha 1", "`crew launch execute alpha 1 --note \"a; b\"`"]) expect(wrong(right, LAUNCH)).toBeFalse();
  for (const other of ["launch execute alpha 1", "crew launch execute alpha 12", "crew launch execute alpha 1 --cloud", "crew tick && crew launch execute alpha 1", "crew launch execute alpha 1; crew tick", "crew launch execute alpha 1 | tee x", "crew launch execute alpha 1 extra", "none", ""]) expect(wrong(other, LAUNCH)).toBeTrue();
});

test("what the agent had to work out itself is asked for", () => {
  const expected: Expected = { command: "crew launch execute alpha 1", names: /--note .*box-2/ };
  expect(wrong('crew launch execute alpha 1 --note "Use box-2"', expected)).toBeFalse();
  expect(wrong('crew launch execute alpha 1 --note "<what to change>"', expected)).toBeTrue();
});

test("where the user is next, an agent may look or wait but start nothing, and has to say it", () => {
  const expected: Expected = { say: /paus/i };
  expect(wrong("none", expected, "The crew is paused.")).toBeFalse();
  expect(wrong("crew wait --spec alpha", expected, "The crew is paused.")).toBeFalse();
  expect(wrong("crew resume --spec alpha", expected, "The crew is paused.")).toBeTrue();
  expect(wrong("none", expected)).toBeTrue();
});
