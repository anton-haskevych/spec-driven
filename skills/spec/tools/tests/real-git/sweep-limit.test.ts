import { describe, expect, test } from "bun:test";
import { gitTestsSelected, sweepRefusal } from "./sweep-limit";

const files = ["claims", "crew-a", "crew-b", "crew-c", "crew-d"].map(name => `skills/tests/${name}.git.test.ts`).concat("skills/tests/crew-fast.test.ts");
const selected = (command: string) => gitTestsSelected(command.split(" "), files);

describe("wide real Git runs", () => {
  test("counts what each way of asking would run", () => {
    expect(selected("bun test")).toBe(5);
    expect(selected("bun test --timeout 240000")).toBe(5);
    expect(selected("bun test --timeout 240000 crew")).toBe(4);
    expect(selected("bun test --timeout 240000 " + files.join(" "))).toBe(5);
    expect(selected("bun test ./skills/tests/crew-a.git.test.ts skills/tests/crew-fast.test.ts")).toBe(1);
    expect(selected("bun test skills/tests/crew-a.git.test.ts -t crew launch")).toBe(1);
    expect(selected("bun test -t crew launch")).toBe(0);
    expect(selected("bun test --path-ignore-patterns **/*.git.test.ts")).toBe(0);
  });

  test("three files pass and four are refused", () => {
    expect(sweepRefusal(3)).toBeUndefined();
    expect(sweepRefusal(4)).toContain("SPEC_GIT_SWEEP=1");
  });
});
