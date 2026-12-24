import { expect, test } from "bun:test";
import type { Worker } from "../crew/rules/crews";
import { mergeRefusal } from "../crew/rules/merging";

const sitter = (more: Partial<Worker> = {}): Worker => ({ id: "w", project: "crm", run: "r", host: "codex", kind: "babysit", spec: "alpha", target: "A", title: "alpha babysit A", madeAt: 0, state: "started", branch: "feat/alpha-pr-a", ...more });
const PR = { branch: "feat/alpha-pr-a", now: false, hold: false };

test("a crew's worker merges only the green PR it was sent to merge", () => {
  expect(mergeRefusal(sitter(), PR)).toBeUndefined();
  expect(mergeRefusal(sitter({ launch: { hold: true } }), PR)).toContain("hold");
  expect(mergeRefusal(sitter(), { ...PR, branch: "feat/other" })).toContain("feat/other");
  expect(mergeRefusal(sitter(), { ...PR, now: true })).toContain("--now");
  expect(mergeRefusal(sitter({ kind: "execute", target: "1" }), PR)).toContain("babysitter");
});

test("a person's session merges what it is told to, unless it was asked to hold", () => {
  const anything = { branch: "feat/other", now: true, hold: false };
  expect(mergeRefusal(undefined, anything)).toBeUndefined();
  expect(mergeRefusal(sitter({ run: undefined }), anything)).toBeUndefined();
  expect(mergeRefusal(undefined, { ...anything, hold: true })).toContain("hold");
});
