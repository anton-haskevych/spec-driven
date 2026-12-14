import { afterEach, beforeEach, expect, test } from "bun:test";
import { linkSync, renameSync } from "node:fs";
import { join } from "node:path";
import { priorBranchApproval, publicationAnswer, releaseAnswer } from "../runtime/codex/branch-release";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("branch-release-"); });
afterEach(() => tree.cleanup());

type Step = Parameters<typeof priorBranchApproval>[0];
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function fixture(canonical = true) {
  const { root: cwd } = tree;
  const common = join(cwd, ".git");
  const codexRoot = join(cwd, "package");
  const target = { spec: "alpha", phase: "1", branch: "feat/alpha", defaultBranch: "main", head: "3".repeat(40), docs: "branch" } as const;
  const publication = { work: "2".repeat(40), head: target.head, main: "1".repeat(40), note: "Some note.\n", path: "phase-1.md" };
  const approval = {
    turnId: "original", replyId: "approved", messages: { question: "prompt", answer: "yes" },
    executionPath: join(codexRoot, canonical ? "skills/spec/SKILL.md" : "skills/spec-handoff/SKILL.md"),
    binding: "prior", questionHash: hash("original question"), requestHash: hash((canonical ? "handoff " : "") + "alpha 1"),
  };
  const captured: Step["captured"] = { binding: "release request", async priorApproval(turn, answer, includeMessages) {
    if (turn === "entry" && answer === publicationAnswer && includeMessages) return structuredClone(approval);
  } };
  tree.write(".git/spec-board/writer-floor.json", "original");
  const file = tree.write(".git/spec-board/entry.json", "original");
  for (const suffix of [".success", ".installed", ".handoff"]) tree.write(".git/spec-board/entry.json" + suffix, "original");
  const step: Step = { common, file, captured, base: { cwd, target }, selection: { codexRoot } };
  return { step, publication, approval, read: () => priorBranchApproval(step, "entry") };
}

test.each([true, false])("release approval binds the original target and selected skill (canonical %s)", async canonical => {
  const { read, approval, step, publication } = fixture(canonical);
  const prior = await read();
  if (!prior) throw Error("missing prior approval");
  const prompt = prior.question(publication);
  expect(prompt).toContain(releaseAnswer);
  expect(prompt).not.toContain(publicationAnswer);
  expect(prior.matches("original question")).toBeTrue();
  expect(prior.matches("different question")).toBeFalse();
  expect(await prior.current()).toBeTrue();
  approval.messages.answer = "replacement";
  expect(await prior.current()).toBeFalse();
  expect((await read())?.question(publication)).not.toBe(prompt);
  approval.messages.answer = "yes";
  step.captured.binding = "different release request";
  expect((await read())?.question(publication)).not.toBe(prompt);
  approval.requestHash = hash("handoff beta 1");
  expect(await read()).toBeUndefined();
});

test.each(["writer-floor.json", "entry.json", "entry.json.success", "entry.json.installed", "entry.json.handoff"])(
  "even byte-identical replacement of %s invalidates a pending release question", async name => {
    const { read, publication, step } = fixture();
    const prior = await read();
    if (!prior) throw Error("missing prior approval");
    const prompt = prior.question(publication);
    const path = join(step.common, "spec-board", name);
    renameSync(tree.write("replacement", "original"), path);
    expect(prior.intact()).toBeFalse();
    expect(await prior.current()).toBeFalse();
    expect((await read())?.question(publication)).not.toBe(prompt);
    linkSync(path, join(step.common, "duplicate"));
    await expect(read()).rejects.toThrow("unverified handoff receipt");
  });
