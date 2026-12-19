import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");

test("one-spec crew instructions use scoped commands and retain the default review hold", () => {
  const text = read("oversee-crew.md").split(/^## .*One spec/m)[1] ?? "";
  for (const command of [
    "crew overseer --spec <spec>", "ready <spec> --order",
    "crew start --spec <spec> [--ship-alone <group,…>]", "crew tick --spec <spec>",
  ]) expect(text).toContain(`\`${command}\``);
  expect(text).toMatch(/`PR moment: <spec> final PR`.*`crew launch babysit <spec> default`/);
  expect(text).toContain("`Finished: <spec>");
  expect(text).toMatch(/`ship:`.*`pr.ship`.*`hold-for-review`/);
});

test("lane workers merge before execution and push through merge-back at handoff", () => {
  const execute = read("execute.md");
  expect(execute).toContain("tools/spec.ts merge-back <spec>`");
  expect(execute).toContain("merge-back <spec> --push");
  const handoff = read("handoff.md");
  const merge = "tools/spec.ts merge-back <spec-name>";
  expect(handoff).toContain(merge + "`");
  expect(handoff.indexOf(merge + " --push`")).toBeGreaterThan(handoff.indexOf(merge + "`"));
  expect(handoff).toContain("claim release <spec-name> <phase>");
  expect(handoff).toContain("--continue");
  expect(read("babysit.md")).toContain("pre-PR checks");
});
