import { describe, expect, test } from "bun:test";
import { parseOwnerArgs } from "../commands/owner";

describe("parseOwnerArgs", () => {
  test("takes a spec and a name, me or none", () => {
    expect(parseOwnerArgs(["a", "Taras Korpach"])).toEqual({ spec: "a", who: { kind: "name", name: "Taras Korpach" } });
    expect(parseOwnerArgs(["a", "me"])).toEqual({ spec: "a", who: { kind: "me" } });
    expect(parseOwnerArgs(["a", "None"])).toEqual({ spec: "a", who: { kind: "none" } });
  });

  test("anything else is the usage line; a name under 3 letters to match on is refused", () => {
    for (const args of [[], ["a"], ["a", "taras", "b"]]) expect(parseOwnerArgs(args)).toBe("usage: owner <spec> <name|me|none>");
    expect(parseOwnerArgs(["a", "tk"])).toBe('owner: "tk" is too short to match anyone; use at least 3 letters of their name');
    expect(parseOwnerArgs(["a", "Тарас"])).toBe('owner: "Тарас" is too short to match anyone; use at least 3 letters of their name');
  });
});
