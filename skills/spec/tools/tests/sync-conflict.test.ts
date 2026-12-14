import { expect, test } from "bun:test";
import { resolutionQuestion, validResolution, type DocsConflict } from "../publish/managed-sync";

const request: DocsConflict = {
  target: { spec: "alpha", phase: "1", branch: "feat/alpha", defaultBranch: "main", docs: "branch", head: "a".repeat(40) },
  head: "b".repeat(40), main: "c".repeat(40), path: "docs/specs/alpha/technical.md", text: "Combined\n",
};
const conflict = { original: "ours", incoming: "theirs", base: "d".repeat(40), ours: "e".repeat(40), theirs: "f".repeat(40), ref: "refs/spec-driven/resolutions/one" };

test.each(["", "  ", "\0", "\ud800", "choice\n<<<<<<< HEAD", "=======\n", ">>>>>>> end", "||||||| base"])(
  "rejects unsafe or unresolved text %j", value => expect(validResolution(value)).toBeFalse(),
);

test("a separate local decision pins exact bytes, source blobs, tips, policy, registration and actor", () => {
  expect(validResolution(request.text)).toBeTrue();
  const question = resolutionQuestion(request, conflict, "actor", ["board"]);
  expect(question).toContain("Yes, resolve locally");
  for (const next of [
    { text: "Combined" }, { main: request.head }, { head: request.main }, { path: "other.md" },
    { target: { ...request.target, docs: "main" } as const },
  ]) expect(resolutionQuestion({ ...request, ...next }, conflict, "actor", ["board"])).not.toBe(question);
  expect(resolutionQuestion(request, { ...conflict, ours: conflict.base }, "actor", ["board"])).not.toBe(question);
  expect(resolutionQuestion(request, conflict, "other", ["board"])).not.toBe(question);
  expect(resolutionQuestion(request, conflict, "actor", ["other"])).not.toBe(question);
});
