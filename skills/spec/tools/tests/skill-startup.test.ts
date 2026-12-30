import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (name: string) => readFileSync(join(import.meta.dir, "../..", name), "utf8");
const execute = read("execute.md");
const [orientation, loading] = read("resume.md").split("## Stage B — Deep context load");
const stageB = "(resume.md#stage-b--deep-context-load)";

test("a bare name or automatic pick enters the resolved job before registration", () => {
  const main = read("SKILL.md");
  const change = "(SKILL.md#changing-modes-in-this-chat)";
  expect(main.split("## Routing\n")[1]).toContain("(#changing-modes-in-this-chat)");
  expect(execute.split("take its top row")[1]?.split("\n")[0]).toContain(change);
  expect(main.split("## Changing modes in this chat")[1]?.split("\n## ")[0]).toMatch(/author.*Sending a review.*before registration/is);
  const native = read("native-entry.md");
  expect(native).toContain('spec "review <spec>"');
  expect(native).toContain('spec "prep <spec>"');
  expect(native).toMatch(/override.*stop/i);
});

test("only authorized work continues from Stage B to execution", () => {
  expect(orientation?.split("## Stage A")[0]).toMatch(/wait.*context.only.*stop.*placement/is);
  expect(loading).toMatch(/Context only.*stop.*authorized work.*execute.md#1-load-the-principles/is);
  const opening = execute.split("## 0. Entry")[0];
  expect(opening).toMatch(/merge.back.*hand off.*task.*evidence.*recon.*preflight.*code council/is);
  expect(read("handoff.md").split("## 0.")[0]).toMatch(/update.*pending.*commit.*finish/is);
});

test("direct and native entry route supplied packs through the shared load", () => {
  expect(execute.split("## 1. Load the principles")[1]?.split("\n## ")[0]).toContain("(references/start-phase.md)");
  expect(read("references/start-phase.md")).toContain(stageB.replace("(", "(../"));
  expect(read("native-entry.md")).toContain(stageB);
  expect(orientation).toContain("### A.5. Stop");
  expect(orientation).not.toContain("context execute");
  expect(loading).toContain("**Context only**");
  expect(loading).toContain("(execute.md#1-load-the-principles)");
});

