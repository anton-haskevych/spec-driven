import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const read = (file: string) => readFileSync(join(SKILL_DIR, file), "utf8");
const section = (text: string, heading: string) => text.split(heading)[1]?.split("\n## ")[0] ?? "";
const CLOSE_CHECK = "spec.ts close-check <spec-name>";

describe("close sentence wiring", () => {
  test("SKILL.md *Reports* ends every work report with close-check's sentence, before the rows or the PR question", () => {
    const reports = section(read("SKILL.md"), "## Reports");
    expect(reports).toContain("spec.ts close-check <name>");
    expect(reports).toContain("before *Next sessions* or execute.md §10's question");
    expect(reports).toContain("print its last line as is");
    expect(reports).toContain("Crew workers keep their `Crew:` line and print no sentence");
  });

  test("SKILL.md *Send to origin* ends with close-check", () => {
    expect(section(read("SKILL.md"), "## Send to origin")).toContain("spec.ts close-check <name>");
  });

  test("handoff runs close-check after the send and ends the session document only after it", () => {
    const handoff = read("handoff.md");
    const send = handoff.indexOf("Send as SKILL.md → *Send to origin* says");
    const check = handoff.indexOf(CLOSE_CHECK);
    const end = handoff.indexOf("spec.ts session end");
    expect(send).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(send);
    expect(end).toBeGreaterThan(check);
  });

  test("handoff's completion block prints the sentence, and a crew worker prints none", () => {
    const signal = section(read("handoff.md"), "## 4. Signal completion");
    expect(signal).toContain("<the close sentence from Commit>");
    expect(signal).toContain("no close sentence");
  });

  test.each(["review.md", "update.md", "babysit.md"])("%s ends its report with close-check's sentence", (mode) => {
    expect(read(mode)).toContain(CLOSE_CHECK);
  });
});
