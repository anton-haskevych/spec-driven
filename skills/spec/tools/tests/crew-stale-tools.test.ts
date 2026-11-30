import { describe, expect, test } from "bun:test";
import { newerVersion, staleToolsLine } from "../crew/stale-tools";

describe("stale tools", () => {
  test("the newest installed version above the crew's own, by semver; none when it is the newest", () => {
    expect(newerVersion("2.68.0", ["2.69.0", "2.70.1", "2.9.9", "notes"])).toBe("2.70.1");
    expect(newerVersion("2.70.1", ["2.69.0", "2.70.1"])).toBeUndefined();
  });

  test("a crew calling an old cache copy is told the path to the newest one", () => {
    const tools = "/cache/spec-driven/2.68.0/skills/spec/tools";
    expect(staleToolsLine(tools, () => ["2.68.0", "2.70.1"])).toBe(
      "Stale tools: this crew calls spec-driven 2.68.0, 2.70.1 is installed → call bun /cache/spec-driven/2.70.1/skills/spec/tools/spec.ts from now on",
    );
  });

  test("a checkout that isn't a versioned cache copy, or an unreadable cache, says nothing", () => {
    expect(staleToolsLine("/src/spec-driven/skills/spec/tools", () => ["2.99.0"])).toBeUndefined();
    expect(staleToolsLine("/cache/spec-driven/2.68.0/skills/spec/tools", () => { throw new Error("EACCES"); })).toBeUndefined();
  });
});
