import { expect, test } from "bun:test";
import { projectGuidance } from "../context/project-guidance";

test("existing project instructions keep their scope, including nested spec roots", () => {
  const files = new Set(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".claude/rules", "app/AGENTS.md", "other/CLAUDE.md"]);
  const text = projectGuidance("app/docs/specs/cart", (file) => files.has(file));
  expect(text).toContain("AGENTS.override.md");
  expect(text).not.toContain("`AGENTS.md`");
  expect(text).toContain("app/AGENTS.md");
  expect(text).toContain("`CLAUDE.md`");
  expect(text).toContain(".claude/rules");
  expect(text).toContain("app/docs/specs/cart/ledger/INDEX.md");
  expect(text).not.toContain("other/");
  expect(projectGuidance("docs/specs/cart", () => false)).not.toContain("AGENTS.md");
});
