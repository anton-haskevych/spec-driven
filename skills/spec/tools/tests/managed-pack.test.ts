import { expect, test } from "bun:test";
import { executePack, resumePack, type PackInput } from "../context/packs";
import { loadPackReferences } from "../context/references";
import { parseLesson } from "../lessons/project-ledger";
import { phaseState } from "./factories";

const first = phaseState({ id: "1", name: "Other" });
const phase = phaseState({ id: "2a", name: "Chosen", entry: "- [ ] edit `src/file.ts`" });
const input: PackInput = {
  state: { spec: { name: "alpha", dir: "/unused" }, hasProgress: true, phases: [first, phase] },
  doctor: "doctor: clean", lessons: [], relations: "none", ready: { ready: [first, phase], waiting: [], edgesDeclared: true },
  held: new Map(), playbooks: [],
};

test("shared orientation targets the exact phase without changing ordinary selection or ready order", () => {
  const pack = resumePack({ ...input, managedPhase: phase.id });
  expect(pack).toContain("### Next chunk: Phase 2a — Chosen");
  expect(pack).toContain("Ready now: 1 Other · 2a Chosen");
  expect(resumePack(input)).toContain("### Next chunk: Phase 1");
  for (const managedPhase of ["2A", "3", ""]) {
    expect(resumePack({ ...input, managedPhase })).toContain("Requested phase unavailable");
  }
  const paused = resumePack({ ...input, managedPhase: phase.id, lifecycle: { status: "paused", stopped: true } });
  expect(paused).toContain("Stop execution: spec is paused");
  expect(paused).not.toContain("Next chunk: Phase");
  const ready = { ...input.ready, ready: [first], waiting: [{ phase, reasons: ["dependency"] }] };
  const waiting = resumePack({ ...input, managedPhase: phase.id, ready });
  expect(waiting).toContain("Requested phase: Phase 2a — Chosen (waiting)");
  expect(waiting).not.toContain("Next chunk: Phase 1");
});

test("shared execution gives no legacy dispatcher or implicit hook advice", () => {
  const lesson = parseLesson("/rule.md", "rule.md", "---\nkind: gotcha\npaths: [src/**]\n---\n# Preserve work\n");
  if (!lesson) throw Error("invalid lesson fixture");
  const lessons = Array.from({ length: 60 }, (_, i) => ({ ...lesson, name: `rule-${i}.md`, title: "Preserve work ".repeat(6) }));
  const pack = executePack({ ...input, managedPhase: phase.id, lessons }, phase, "requested", loadPackReferences(() => undefined));
  expect(pack).toContain("Preserve work");
  expect(pack).toContain("more lessons match");
  expect(pack).not.toMatch(/the edit hook|spec\.ts|local-pilot/);
});
