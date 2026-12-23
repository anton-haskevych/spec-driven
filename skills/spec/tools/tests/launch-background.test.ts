import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBackgrounded } from "../runtime/claude/background";

const FIXTURE = readFileSync(join(import.meta.dir, "fixtures", "claude-bg-stdout.txt"), "utf8");

test("the id and name are read from what claude --bg prints, after the service-start line too", () => {
  expect(parseBackgrounded(FIXTURE)).toEqual({ id: "8b25966f", name: "crew-probe-ctl" });
  expect(parseBackgrounded(FIXTURE.split("\n").slice(1).join("\n"))).toEqual({ id: "8b25966f", name: "crew-probe-ctl" });
  expect(parseBackgrounded("Workspace not trusted.\n")).toBeUndefined();
});
