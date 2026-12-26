import { expect, test } from "bun:test";
import { readySet } from "../ready/ready-set";
import { executePack, resumePack, type PackInput } from "../context/packs";
import { loadPackReferences } from "../context/references";
import { changePlanners } from "../plan/intents";
import { validateRecordDoc } from "../plan/kinds";
import { noteDigest } from "../plan/ops/note-baseline";
import { joinedSpecState, readJoinedPlan } from "../plan/state-source";
import type { SavedChange } from "../record/unsent";
import { withUnsent } from "../record/with-unsent";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";

const spec = { name: "checkout", dir: "/nonexistent/checkout" };
const target = { spec: spec.name, phase: "1" };
const references = loadPackReferences(() => undefined);
const frozen = "---\ngate: design\ncode: false\n---\n## Deliverables\n- [ ] local task\n";
const edit = { command: "task", args: { ...target, action: "edit", task: "1.1", text: "queued change" } };

const before = (note: string) => ({ note, by: "s0", at: "2026-11-10T00:00:00Z" });

function joined(prose?: string, intents: SavedChange[] = [], handoff?: string) {
  const doc = phaseDoc({ handoff: handoff ? before(handoff) : undefined, gate: "outward", playbook: "release", tasks: [task({ text: "tracking task" })] });
  const view = viewOf(joinedDocs(spec.name, [doc], { layout: 4 }));
  const plan = readJoinedPlan(withUnsent(view, [edit, ...intents], changePlanners, validateRecordDoc), spec.name);
  if (!plan) throw new Error("Missing joined plan");
  expect(plan.phases[0]?.tasks[0]?.text).toBe("queued change");
  const state = joinedSpecState(spec, (file) => file === doc.file ? prose : file === "in-flight/phase-1.md" ? "stale local note" : undefined, plan);
  const phase = state.phases[0];
  if (!phase) throw new Error("Missing joined phase");
  const input: PackInput = {
    state, doctor: Array(6).fill("other issue").join("\n"), lessons: [], relations: "", held: new Map(),
    playbooks: [], settings: "Settings: self-approve gates design", ready: { ready: [phase], waiting: [], edgesDeclared: true },
  };
  return { input, phase, pack: executePack(input, phase, "chosen", references) };
}

test("effective mode and gate survive frontmatter removal and a narrower crew setting", () => {
  const { pack } = joined(frozen);
  expect(pack).toContain("Phase 1 · code · gate outward · playbook release");
  expect(pack).toContain("self-approve gates design");
  expect(pack).toContain("queued change");
  expect(pack).not.toMatch(/tracking task|local task|gate: design|Task phase/);
});

test("a joined phase cut before queued work or missing prose stops for effective tasks", () => {
  for (const prose of ["p".repeat(8100) + "\n" + frozen, undefined]) {
    const { pack, phase } = joined(prose);
    if (prose) expect(phase.entry?.indexOf("queued change")).toBeGreaterThan(8000);
    expect(pack).toContain(prose ? "Partial" : "Missing");
    expect(pack).toContain("phases/phase-1.md (prose only)");
    expect(pack).toContain("Stop");
    expect(pack).toContain("specs/checkout/phases/1.json");
    expect(pack).toContain("including queued edits");
    expect(pack).not.toMatch(/tracking task|local task|git show/);
    const { input } = joined(prose);
    const assigned = executePack({ ...input, startup: "Assigned" }, phase, "assigned", references);
    expect(assigned.split("1.1 queued change")).toHaveLength(2);
    expect(assigned).not.toMatch(/local task|tracking task/);
    if (!prose) expect(assigned).toContain("Missing — check phases/phase-1.md");
  }
});

test("a cut after live tasks only needs the remaining local prose", () => {
  const { pack } = joined(frozen + "\n## Notes\n" + "n".repeat(8000));
  expect(pack).toContain("queued change");
  expect(pack).toContain("phases/phase-1.md (prose only)");
  expect(pack).not.toContain("including queued edits");
});

const authored = { ...target, by: "s1", at: "2026-12-11T12:00:00Z" };
const replacing = (note?: string) => ({ basedOn: { note: noteDigest(note === undefined ? undefined : before(note)), tip: "t1" } });
const replacement = { command: "note", args: { ...authored, note: "queued replacement " + "x".repeat(8000), ...replacing("stale tracking note") } };
const ask = { command: "ask", args: { ...authored, question: "Proceed?" } };
const answer = { command: "answer", args: { ...authored, text: "approved by team" } };

test("oversized overlaid handoffs require the effective note in both stages", () => {
  for (const intents of [[replacement], [replacement, ask, answer]]) {
    const { input, pack } = joined(frozen, intents, "stale tracking note");
    const text = input.state.inFlight?.[0]?.text;
    expect(text).toContain("queued replacement");
    if (intents.length > 1) expect(text).toContain("approved by team");
    for (const rendered of [pack, resumePack(input)]) {
      expect(rendered).toContain("Stop until recovered");
      expect(rendered).toContain("specs/checkout/phases/1.json handoff");
      expect(rendered).toContain("queued edits");
      if (intents.length > 1) expect(rendered).toContain("questions and answers");
      expect(rendered).not.toMatch(/git show|in-flight\/phase-1.md|stale (local|tracking)|queued replacement/);
    }
  }
});

test("question-only overflow has no file fallback or unlimited park preview", () => {
  const question = "Approve " + "q".repeat(8200);
  const { input, pack } = joined(frozen, [{ ...ask, args: { ...authored, question } }]);
  expect(input.state.inFlight?.[0]?.text).toContain(question);
  for (const rendered of [pack, resumePack(input)]) {
    expect(rendered).toContain("Parked: Phase 1");
    expect(rendered).toContain("questions and answers");
    expect(rendered).toContain("Stop until recovered");
    expect(rendered).not.toMatch(/in-flight\/phase-1.md|q{100}|stale local/);
  }
});

test("an ordinary pack names a predecessor note it cannot show instead of a stale file", () => {
  const { input, phase } = joined(frozen, [replacement, ask, answer], "stale tracking note");
  const second = { ...phase, id: "2", name: "Total", edges: { ...phase.edges, needs: ["1"] } };
  const pack = executePack({ ...input, ready: { ...input.ready, ready: [second] } }, second, "chosen", references);
  expect(pack).toContain("Missing effective content for specs/checkout/phases/1.json");
  expect(pack).not.toMatch(/stale (local|tracking) note/);
});

test("inventory gets the CI boundary, hosting and its consumer get the complete effective handoff", () => {
  const outstanding = "Review " + "t".repeat(8500) + " after approval";
  const hosting = phaseDoc({ id: "8b", pr: "H", tasks: [task({ id: "8b.1", text: "ship hosting", done: true, evidence: "signed" }), task({ id: "8b.2", text: outstanding })] });
  const phases = [phaseDoc({ id: "1a" }), hosting, phaseDoc({ id: "11", needs: ["8b"] })];
  const view = viewOf(joinedDocs(spec.name, phases, { layout: 4 }));
  const note = "Rehearsal " + "n".repeat(9000) + " pending review";
  const question = "Can we proceed? " + "q".repeat(8100);
  const queued = [
    { ...replacement, args: { ...replacement.args, phase: "8b", note, ...replacing() } },
    { ...ask, args: { ...ask.args, phase: "8b", question } },
    { ...answer, args: { ...answer.args, phase: "8b" } },
  ];
  const plan = readJoinedPlan(withUnsent(view, queued, changePlanners, validateRecordDoc), spec.name)!;
  const state = joinedSpecState(spec, file => file === "in-flight/pr-H.md" ? "group details" : file === "in-flight.md" ? "legacy details"
    : file.startsWith("phases/") ? "**Goal:** Change `collector.ts`." : undefined, plan);
  const refs = loadPackReferences(file => file === "code-map.md" ? "| File | Why |\n| `collector.ts` | inventory |\n| `ci.yml` | 1a owns collector CI with 8b |" : undefined);
  const input = { state, ready: readySet(state, new Map()), startup: "Verified", held: new Map(), doctor: "", lessons: [], relations: "", playbooks: [] };
  for (const phase of state.phases) {
    const pack = executePack(input, phase, "assigned", refs);
    expect(pack).toContain("legacy details");
    if (phase.id === "1a") {
      expect(pack).toContain("1a owns collector CI");
      expect(pack).not.toMatch(/Rehearsal|approved by team|group details/);
    } else {
      expect(pack.split(note)).toHaveLength(2);
      expect(pack).toContain(question);
      expect(pack).toContain("approved by team");
      if (phase.id === "8b") {
        expect(pack).toContain("group details");
        expect(pack.split(outstanding)).toHaveLength(2);
        expect(pack).toContain("8b.1 ship hosting — signed");
      }
    }
  }
});
