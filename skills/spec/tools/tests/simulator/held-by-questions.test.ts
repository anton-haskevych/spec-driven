import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { phasesHeldByQuestions } from "../../crew/rules/held-by-questions";
import { phaseEdges, phaseState } from "../factories";
import { holdsInEveryOrder } from "./random-orders";

interface Phase { spec: string; phase: string; done: boolean; asked: boolean; needs: Need[] }
interface Need { spec: string; phase: string; written: string }

const SPECS = ["alpha", "beta"], IDS = ["1", "2", "3a", "4"];
const phases = SPECS.flatMap((spec) => IDS.map((phase) => ({ spec, phase })));

const chance = fc.record({ done: fc.integer({ min: 0, max: 3 }), asked: fc.integer({ min: 0, max: 4 }), needs: fc.array(fc.nat(phases.length - 1), { maxLength: 2 }), style: fc.nat(2) });

// Each phase needs only earlier ones, so a plan has no loop.
const plan = fc.tuple(...phases.map(() => chance)).map((drawn) => drawn.map(({ done, asked, needs, style }, at): Phase => {
  const own = phases[at]!;
  const refs = needs.filter((need) => need < at).map((need): Need => {
    const { spec, phase } = phases[need]!;
    const written = spec !== own.spec ? `${spec}#${phase}` : [phase, `Phase ${phase}`, `${spec}#${phase}`][style]!;
    return { spec, phase, written };
  });
  return { ...own, done: done === 0, asked: asked === 0, needs: refs };
}));

test("a question holds its own phase and what needs it, and never a finished phase or anything else", async () => {
  await holdsInEveryOrder(plan, (all) => {
    const states = new Map(SPECS.map((spec) => [spec, { phases: all.filter((phase) => phase.spec === spec).map(({ phase, done, needs }) =>
      phaseState({ id: phase, done, edges: phaseEdges({ declared: true, needs: needs.map(({ written }) => written) }) })) }]));
    const waits = (phase: Phase): boolean => !phase.done
      && (phase.asked || phase.needs.some((need) => all.some((other) => other.spec === need.spec && other.phase === need.phase && waits(other))));
    expect([...phasesHeldByQuestions(all.filter(({ asked }) => asked), states)].sort())
      .toEqual(all.filter(waits).map(({ spec, phase }) => `${spec}#${phase}`).sort());
  }, 500);
});

test("a phase that needs a whole spec waits for a question on any of its phases", () => {
  const states = new Map([
    ["alpha", { phases: [phaseState({ id: "1" }), phaseState({ id: "2" })] }],
    ["beta", { phases: [phaseState({ id: "1", edges: phaseEdges({ declared: true, needs: ["alpha"] }) }), phaseState({ id: "2", edges: phaseEdges({ declared: true, needsMerged: ["alpha#1-2"] }) })] }],
  ]);
  expect([...phasesHeldByQuestions([{ spec: "alpha", phase: "2" }], states)]).toEqual(["alpha#2", "beta#1", "beta#2"]);
});

test("a question on an optional ask blocks its named dependents only", () => {
  const states = new Map([
    ["alpha", { phases: [phaseState({ id: "1", done: true }), phaseState({ id: "2", work: "ask", code: false })] }],
    ["beta", { phases: ["alpha", "alpha#2"].map((ref, i) =>
      phaseState({ id: String(i + 1), edges: phaseEdges({ declared: true, needs: [ref] }) })) }],
  ]);
  expect([...phasesHeldByQuestions([{ spec: "alpha", phase: "2" }], states)]).toEqual(["alpha#2", "beta#2"]);
});
