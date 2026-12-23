import { describe, expect, test } from "bun:test";
import { parseShipArgs, shipEdit, type ShipRequest } from "../commands/ship";
import { planSpecField } from "../core/land-spec-field";

const claudeMd = (ship?: string) => `---\nstatus: active\n${ship === undefined ? "" : `ship: ${ship}\n`}---\n# Spec\n`;

describe("parseShipArgs", () => {
  test("reads a spec and a mode in any case", () => {
    expect(parseShipArgs(["a", "Hold-For-Review"])).toEqual({ spec: "a", mode: "hold-for-review" });
  });

  test("prints the usage for a malformed call, and names a word that is not a mode", () => {
    for (const args of [[], ["a"], ["a", "auto", "b"]]) expect(parseShipArgs(args)).toBe("usage: ship <spec> <auto|hold-for-review>");
    expect(parseShipArgs(["a", "hold"])).toBe("ship: hold is not a ship mode; use auto or hold-for-review");
  });
});

const planShip = (request: ShipRequest, text: string) => planSpecField(shipEdit(request), text);

describe("the ship field", () => {
  test("adds the line, rewrites another mode and says when it is already set", () => {
    expect(planShip({ spec: "a", mode: "auto" }, claudeMd())).toMatchObject({ kind: "write", text: claudeMd("auto"), message: "[ship] a auto" });
    expect(planShip({ spec: "a", mode: "auto" }, claudeMd("hold-for-review"))).toMatchObject({ kind: "write", text: claudeMd("auto") });
    expect(planShip({ spec: "a", mode: "auto" }, claudeMd("auto"))).toEqual({ kind: "unchanged", reason: "a is already auto" });
  });

  test("refuses a CLAUDE.md with no frontmatter", () => {
    expect(planShip({ spec: "a", mode: "auto" }, "# Spec\n")).toEqual({ kind: "refused", reason: "a's CLAUDE.md: entry has no frontmatter" });
  });
});
