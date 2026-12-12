import { afterEach, beforeEach, expect, test } from "bun:test";
import { exactPhase } from "../context/select-phase";
import { phaseState } from "./factories";
import { contextPack } from "../commands/context";
import { notARepoRunner } from "./stub-runner";
import { run } from "../spec";
import { contextDeps, createContextFixture } from "./context-fixture";
import { pilotPackMode, type LocalPilot } from "../runtime/workflow-capabilities";

let fixture: ReturnType<typeof createContextFixture>;
beforeEach(() => {
  fixture = createContextFixture();
  fixture.write("progress.md", "- [ ] Phase 1 — First → `phases/phase-1.md`\n- [ ] Phase 2 — Second → `phases/phase-2.md`\n");
  fixture.write("phases/phase-1.md", "---\nneeds: []\n---\n- [ ] unrelated work\n");
  fixture.write("phases/phase-2.md", "---\nneeds: []\nplaybook: phase-rule\n---\n- [ ] chosen work\n");
  fixture.write("../_playbook/phase-rule.md", "---\nmatch: { tags: [other] }\n---\nFollow phase override.\n");
});
afterEach(() => fixture.cleanup());

const pilot = (mode: Extract<LocalPilot, { phase: string }>["mode"]): LocalPilot => ({ kind: "local-pilot", spec: "checkout", phase: "2", mode });
function pack(workflow: LocalPilot) {
  return contextPack(fixture.project, { mode: pilotPackMode(workflow), name: workflow.spec, hint: workflow.phase }, contextDeps({ workflow }));
}

test("named orientation cannot select the first ready neighbor or preload the execution ledger", async () => {
  for (const mode of ["resume", "update", "handoff"] as const) {
    const local = await pack(pilot(mode));
    expect(local).toContain("Phase 2 — Second");
    expect(local).toContain("- chosen work");
    expect(local).not.toContain("- unrelated work");
    expect(local).toContain("Follow phase override.");
    expect(local).not.toContain("gotcha-a.md");
  }
  const claude = await contextPack(fixture.project, { mode: "resume", name: "checkout" }, contextDeps());
  expect(claude).toContain("### Next chunk: Phase 1");
  expect(claude).not.toContain("Follow phase override.");
});

test("a completed or waiting target never redirects to another chunk", async () => {
  fixture.write("phases/phase-2.md", "---\nneeds: [1]\n---\n- [ ] chosen work\n");
  expect(await pack(pilot("resume"))).toContain("Phase 2 — Second (waiting)");
  fixture.write("progress.md", "- [ ] Phase 1 — First → `phases/phase-1.md`\n- [x] Phase 2 — Second → `phases/phase-2.md`\n");
  const done = await pack(pilot("resume"));
  expect(done).toContain("Phase 2 — Second (complete)");
  expect(done).not.toContain("- unrelated work");
  expect(done).not.toContain("PR gate");
});

test("status contains the table without follow-ups, stale execution preserves the stop", async () => {
  fixture.write("CLAUDE.md", "---\nstatus: active\nstale: revised design\n---\n# Checkout\n");
  const status = await pack(pilot("status"));
  expect(status).toContain("2 — Second");
  expect(status).not.toContain("Next chunk");
  expect(status).not.toContain("### In-flight");
  const execute = await pack(pilot("execute"));
  expect(execute).toContain("Stale: revised design");
  expect(execute).not.toContain("/spec review");
  expect(execute).toContain("gotcha-a.md");
  expect(execute).not.toContain("gotcha-b.md");
  expect(await run(["playbooks", "checkout"], fixture.project, { workflow: pilot("execute"), runner: notARepoRunner })).toContain("Follow phase override.");
});

test("only local context binds existing project guidance and the original ledger path", async () => {
  fixture.write("../../../AGENTS.md", "Project guidance");
  const local = await pack(pilot("execute"));
  expect(local).toContain("`AGENTS.md`");
  expect(local).toContain("docs/specs/checkout/ledger/INDEX.md");
  const legacy = await contextPack(fixture.project, { mode: "execute", name: "checkout" }, contextDeps());
  expect(legacy).not.toContain("`AGENTS.md`");
});

test("a target lost between checks cannot produce a successful fallback pack", async () => {
  const local = pilot("execute");
  fixture.write("progress.md", "- [ ] Phase 1 — First → `phases/phase-1.md`\n");
  expect(await pack(local)).toBe("");
});

test("exact selection requires a unique id with the original spelling", () => {
  const phase = phaseState({ id: "2a" });
  expect(exactPhase([phase], "2a")).toBe(phase);
  expect(exactPhase([phase], "2A")).toBeUndefined();
  expect(exactPhase([phase, phaseState({ id: "2A" })], "2a")).toBeUndefined();
});
