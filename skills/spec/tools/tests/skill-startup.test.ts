import { describe, expect, test } from "bun:test";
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
  expect(entry).not.toContain("continue at §1");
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

test("the claim retry route belongs only to automatic selection", () => {
  const claim = execute.split("**Claim the phase**")[1]?.split("**A lane")[0];
  expect(claim).toContain("bound choice");
  expect(claim).toContain("unbound automatic pick");
  expect(claim).not.toContain("no phase named by the user");
});

describe("first behavioral test", () => {
  const step = (number: number) => execute.split(`\n## ${number}. `)[1]?.split("\n## ")[0];

  test("bundled recon proposes the first test in the testing estimate", () => {
    expect(step(2)).toMatch(/spec-driven:explore-waves.*phase-exec.*Do not run tests.*Testing-issue estimate/s);
    const estimate = step(2)?.split("Testing-issue estimate")[1]?.split("**Self-scaling")[0];
    const fields = ["behavior", "test location", "fixture or setup gap", "focused command", "expected failing assertion", "missing harness"];
    for (const field of fields) expect(estimate).toContain(field);
    expect(step(1)).toContain("skip to *Task phases*");
  });

  test("review can replace the assertion before the first red", () => {
    expect(step(3)).toMatch(/preflight.*council.*independently.*proposal.*recon note unchanged/i);
    expect(step(5)).toMatch(/replacement assertion.*before TDD.*separate green commit/s);
    const red = step(6)?.split("**Red.**")[1]?.split("**Implement.**")[0];
    expect(red).toContain("reviewed assertion");
    expect(red).toMatch(/setup errors.*zero tests.*unrelated failures/i);
  });
});
