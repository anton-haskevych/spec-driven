import { expect, test } from "bun:test";
import type { Finding } from "./debt-scan";
import { renderChecklist } from "./debt-checklist";

function setup(caller: string, path = "skills/case.test.ts"): Finding {
  const rule = "inspection";
  const operation = "inspect#123";
  return { key: JSON.stringify([rule, path, caller, operation]), rule, path, caller, operation, line: 1, blocking: true, tests: [path] };
}

test("retain decisions across moves and reordering without assigning a removed note to a new identity", () => {
  const first = setup("Original");
  const previous = renderChecklist([first, setup("Other")])
    .replace("- [ ]", "- [x]").replace("Disposition pending", "Keep for rollback\n  See phase 3c");
  const moved = { ...first, line: 99 };
  const next = renderChecklist([moved, moved, setup("Another")], previous);
  expect(next).toContain("[x]");
  expect(next).toContain("case.test.ts:99");
  expect(next).toContain("×2");
  expect(next).toContain("Keep for rollback\n  See phase 3c");
  expect(next).not.toContain("Other");
  expect(renderChecklist([moved, moved, setup("Another")], next)).toBe(next);
  const final = renderChecklist([setup("Renamed")], next);
  expect(final).not.toContain("[x]");
  expect(final).toContain("[ ]");
  expect(final).toContain("Keep for rollback");
  expect(renderChecklist([setup("Renamed")], final)).toBe(final);
});

test("a damaged or duplicate row never silently discards notes", () => {
  const item = setup("Keep");
  const view = renderChecklist([item]);
  expect(() => renderChecklist([item], view + view)).toThrow();
  expect(() => renderChecklist([item], view.replace("- [ ]", "- [?!]"))).toThrow();
});

test("rank by measurement scope without charging duplicate sites twice, keep advisory and unmeasured rows", () => {
  const costly = setup("Costly", "skills/z.test.ts");
  const cheaper = setup("Cheaper");
  const failure = setup("Regression", "skills/failed.test.ts");
  const queue = renderChecklist([cheaper, cheaper, costly, failure, { ...setup("Unknown", "skills/helper.ts"), blocking: false }], "", [
    { path: cheaper.path, ms: 500, source: "CI" }, { path: costly.path, ms: 800, source: "CI" },
    { path: failure.path, ms: 20, source: "CI", failed: true },
    { path: cheaper.path, ms: 2000, source: "Local", caller: cheaper.caller },
  ]);
  expect(queue.indexOf("Regression")).toBeLessThan(queue.indexOf("Costly"));
  expect(queue.indexOf("Costly")).toBeLessThan(queue.indexOf("Cheaper"));
  expect(queue).toContain("CI 500ms file upper bound");
  expect(queue).toContain("Local 2000ms case");
  expect(queue).toContain("Unknown");
  expect(queue).toContain("Unmeasured");
  expect(queue).toContain("Advisory");
});
