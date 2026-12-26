import { linkedProcedure } from "./instructions";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");

test("one-spec crew instructions use scoped commands and retain the default review hold", () => {
  const guide = read("oversee-crew.md");
  const text = linkedProcedure(guide, /^## 7\. One spec$/m);
  expect(guide + text).not.toContain("defaultEnvironmentId");
  expect(text).toMatch(/crew launch babysit <spec> default .*named ship mode/i);
  expect(text).toMatch(/ship-alone group.*this section's ship mode/);
  for (const command of [
    "crew overseer --spec <spec>", "ready <spec> --order",
    "crew start --spec <spec> [--ship-alone <group,…>]", "crew tick --spec <spec>",
  ]) expect(text).toContain(`\`${command}\``);
  expect(text).toMatch(/`PR moment: <spec> final PR`.*`crew launch babysit <spec> default`/);
  expect(text).toContain("`Finished: <spec>");
  expect(text).toMatch(/`ship:`.*`pr.ship`.*`hold-for-review`/);
});

test("the briefing separates a new board run from succession and continuing ownership", () => {
  const guide = read("oversee-crew.md");
  const start = guide.split("## 1. Start")[1]?.split("## 2.")[0] ?? "";
  expect(start).toMatch(/briefing.*continuing.*§3/is);
  const successor = linkedProcedure(start, /Existing crew/);
  expect(successor).toMatch(/came too late.*start nothing.*stop/);
  expect(successor).toMatch(/--replace <overseer>.*only when the user/);
  expect(successor).toMatch(/tick --no-launch.*when the crew runs.*paused crew/);
  expect(linkedProcedure(start, /New board crew/)).toContain("crew board --for me --json");
});

test("lane workers merge before execution and finish after merging again", () => {
  const execute = read("execute.md");
  expect(execute).toContain("tools/spec.ts merge-back <spec>`");
  expect(execute).toContain("merge-back <spec> --push");
  const handoff = read("handoff.md");
  expect(handoff.indexOf("tools/spec.ts finish <spec-name>`")).toBeGreaterThan(handoff.indexOf("tools/spec.ts merge-back <spec-name>`"));
  expect(read("babysit.md")).toContain("pre-PR checks");
});
