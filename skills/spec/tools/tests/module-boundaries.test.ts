import { expect, test } from "bun:test";
import { join } from "node:path";
import { importScanner } from "./real-git/scan";

const tools = join(import.meta.dir, "..");
const scanner = importScanner(tools);

test.each(["cards/confirmed.ts", "board/card-rows.ts"])("%s reads origins without loading creation", entry => {
  for (const writer of ["cards/spec-card.ts", "cards/plans.ts"])
    expect(scanner.reaches(join(tools, entry), [join(tools, writer)]), entry + " loads " + writer).toBeFalse();
});

test.each(["plan/docs/spec-doc.ts", "plan/revision/history.ts"])("%s validates documents without scheduling or editing", entry => {
  const effects = ["plan/revision/priority.ts", "plan/ops/task.ts", "plan/ops/add.ts"];
  expect(scanner.reaches(join(tools, entry), effects.map(path => join(tools, path)))).toBeFalse();
});

test("no shipped module loads itself through another module", () => {
  const production = [...new Bun.Glob("**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs}").scanSync({ cwd: tools })]
    .filter(path => !path.startsWith("tests/") && !path.split("/").includes("fixtures"));
  expect(production.filter(path => {
    const file = join(tools, path);
    return scanner.reaches(file, [file]);
  })).toEqual([]);
});
