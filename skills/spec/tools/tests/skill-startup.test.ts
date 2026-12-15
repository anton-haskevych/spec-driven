import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pilotSteps } from "../runtime/workflow-capabilities";

const read = (name: string) => readFileSync(join(import.meta.dir, "../..", name), "utf8");
const execute = read("execute.md");
const [orientation, loading] = read("resume.md").split("## Stage B — Deep context load");
const stageB = "(resume.md#stage-b--deep-context-load)";

test("direct and native entry route supplied packs through the shared load", () => {
  const entry = execute.split("## 1. Load the principles")[0]!;
  expect(entry).toContain(stageB);
  expect(read("native-entry.md")).toContain(stageB);
  expect(orientation).toContain("### A.5. Stop");
  expect(orientation).not.toContain("context execute");
  expect(loading).toContain("--confirmed -- context execute");
  expect(loading).toContain("**Context only**");
  expect(loading).toContain("(execute.md#1-load-the-principles)");
});

test("confirmed native resume directs the reader to Stage B even for context alone", () => {
  const resume = { kind: "local-pilot", mode: "resume", spec: "example", phase: "2" } as const;
  expect(pilotSteps(resume)).toContain("Stage A only");
  expect(pilotSteps({ ...resume, confirmed: true })).toContain("resume.md Stage B");
});
