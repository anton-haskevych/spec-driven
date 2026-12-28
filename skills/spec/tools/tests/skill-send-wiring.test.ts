import { linkedProcedure } from "./instructions";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RESOLVE_DOCS_STEP } from "../publish/render";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");
const send = linkedProcedure(read("SKILL.md"), /^## Send to origin$/m);

test("send scopes the commit, handles each publication route and closes after resolution", () => {
  expect(send).toContain("git commit -- docs/specs/<name>/");
  for (const command of ["publish-docs <name>", "push", "merge-back <name> --push", "resolve-docs <name> --push"]) {
    expect(send).toContain("spec.ts " + command + "`");
  }
  expect(send.indexOf("spec.ts close-check <name>")).toBeGreaterThan(send.indexOf("spec.ts resolve-docs <name> --push"));
});

test("send follows the named recovery step for up to three rounds and blocks on unnamed refusals", () => {
  expect(RESOLVE_DOCS_STEP).toBe("run spec.ts resolve-docs");
  expect(send).toContain(`— ${RESOLVE_DOCS_STEP}`);
  expect(send).toContain("at most 3 rounds");
  expect(send).toMatch(/no command.*`Blocked:`/);
});

test.each(["handoff.md", "review.md", "prep.md", "create.md", "card.md", "update.md"])("%s uses the shared send rule", file => {
  expect(read(file)).toContain("(references/send.md)");
});

test.each(["review.md", "prep.md", "create.md"])("%s keeps registration warnings separate from named publication conflicts", file => {
  const sync = read(file).split(/\n\s*\n/).find(block => block.includes("spec.ts session register "));
  expect(sync).toContain("`main folder:`");
  expect(sync).not.toContain(RESOLVE_DOCS_STEP);
  expect(sync).toContain("(references/send.md)");
});
