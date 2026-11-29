import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RESOLVE_DOCS_STEP } from "../publish/render";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const read = (file: string) => readFileSync(join(SKILL_DIR, file), "utf8");
const OLD_RULE = /don't retry, force or work around it|Don't retry, force or work around it|the next session merges main/;

describe("send to origin wiring", () => {
  test("SKILL.md *Send to origin* commits the spec's folder, sends, follows a named command for 3 rounds, blocks on the rest", () => {
    const section = read("SKILL.md").split("## Send to origin")[1]?.split("\n## ")[0] ?? "";
    expect(section).toContain("git commit -- docs/specs/<name>/");
    for (const send of ["publish-docs <name>", "spec.ts push", "merge-back <name> --push", "resolve-docs <name> --push"]) expect(section).toContain(send);
    expect(section).toContain("at most 3 rounds");
    expect(section).toContain("A refusal that names no command");
  });

  test("the refusal lines name the step the section follows", () => {
    expect(RESOLVE_DOCS_STEP).toBe("run spec.ts resolve-docs");
    expect(read("SKILL.md")).toContain(`— ${RESOLVE_DOCS_STEP}`);
  });

  test.each(["handoff.md", "review.md", "prep.md", "execute.md"])("%s sends through *Send to origin* and keeps no copy of the old rule", (mode) => {
    expect(read(mode)).toContain("SKILL.md → *Send to origin*");
    expect(read(mode)).not.toMatch(OLD_RULE);
  });

  test.each(["review.md", "prep.md", "create.md"])("%s's sync-first step resolves a docs conflict instead of reading a stale spec", (mode) => {
    expect(read(mode)).toContain("A `sync-main:` line ending `— run spec.ts resolve-docs` is a docs conflict with origin");
  });
});
