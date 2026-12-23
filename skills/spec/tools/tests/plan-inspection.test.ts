import { expect, test } from "bun:test";
import { inspectionLine, recordInspection, uninspected, type PlanView } from "../crew/plan-inspection";
import { crewChoices } from "./crew-choices";
import { expandNamedTick } from "../crew/short-command";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { readyRow } from "./board-factories";
import { phaseDoc, task } from "./record-factories";
import { planned, SPEC } from "./release-world";


const reader = (text = "Build the reader", rest: Partial<PhaseDoc> = {}) => phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text })], ...rest });
const page = phaseDoc({ id: "14", pr: "C", tasks: [task({ id: "14.1", text: "Test it with Playwright on the remote sandbox" })] });
const shown = (text: string) => /Read before it starts: alpha (.*?)\. A check/.exec(text)?.[1];
const codeIn = (text: string) => /--inspected (\w+)/.exec(text)?.[1] ?? "none";

// A crew of one spec: what its overseer read is a note that the next tick starts from.
function reading(reader = "somebody") {
  let note: string | undefined;
  return (phases: PhaseDoc[], { code, starts = false, by = reader }: { code?: string; starts?: boolean; by?: string } = {}) => {
    const { world, phaseTasks } = planned(phases);
    const view: PlanView = { states: world.states!, layouts: world.layouts!, phaseTasks };
    const read = recordInspection({ reader: by, ...(note && { note }) }, view, SPEC, [], code);
    note = read.note;
    const seen = { reader: by, note };
    const { plans: _needsGit, ...board } = world;
    const ready = phases.map(({ id, pr }) => readyRow({ spec: SPEC, phase: id, prGroup: pr }));
    const text = [read.problem, inspectionLine(seen, view, SPEC, [])].filter(Boolean).join("\n");
    return { text, launched: starts ? crewChoices({ ...board, phaseTasks, ready }, { spec: SPEC, unread: uninspected(seen, view, SPEC) }).starts : [] };
  };
}

test("a plan that names no release starts at once, and finishing a task is not a change", () => {
  const tick = reading();
  const two = (done: boolean) => ({ ...page, tasks: [{ ...page.tasks[0]!, done }, task({ id: "14.2", text: "Add the filter" })] });
  expect(tick([reader(), two(false)]).text).toBe("");
  expect(tick([reader(), two(true)], { starts: true })).toEqual({ text: "", launched: ["alpha 11", "alpha 14"] });
});

test("changed wording holds that phase in the same tick, until the overseer accepts exactly what it read", () => {
  const tick = reading();
  tick([reader(), page]);
  const changed = [reader("Check the reader on the live site"), page];
  const held = tick(changed, { starts: true });
  expect(shown(held.text)).toBe("11: 11.1 Check the reader on the live site");
  expect(held.launched).toEqual(["alpha 14"]);
  // Time alone accepts nothing, and neither does a code for an earlier wording.
  expect(tick(changed).text).toBe(held.text);
  const stale = tick([reader("Check the reader after the switch"), page], { code: codeIn(held.text), starts: true });
  expect(stale.text).toContain("no longer matches");
  expect(stale.launched).toEqual(["alpha 14"]);
  expect(tick(changed, { code: codeIn(held.text), starts: true })).toEqual({ text: "", launched: ["alpha 11", "alpha 14"] });
});

test("a changed wait or release counts, and undoing the change needs no reading", () => {
  const tick = reading();
  tick([reader(), page]);
  expect(shown(tick([reader(undefined, { sameFilesAs: ["14"] }), page]).text)).toBe("11: same-files-as 14");
  expect(shown(tick([reader(undefined, { pr: "C" }), page]).text)).toBe("11: ships in C");
  expect(shown(tick([reader(), page, phaseDoc({ id: "15", pr: "C", tasks: [task({ id: "15.1", text: "More" })] })]).text)).toContain("15: ships in C; 15.1 More");
  expect(tick([reader(), page]).text).toBe("");
});

test("a first or taken-over run asks only about open work that names a release and doesn't wait for one yet", () => {
  const tick = reading();
  const check = phaseDoc({ id: "11a", code: false, needsMerged: ["11"], tasks: [task({ id: "11.2", text: "Read the installed version" })] });
  const phases = [reader("Verify on production after the PR merges"), check, page];
  const { text, launched } = tick(phases, { starts: true });
  expect(shown(text)).toBe("11: 11.1 Verify on production after the PR merges");
  expect(launched).toEqual(["alpha 14"]);
  expect(tick(phases, { code: codeIn(text) }).text).toBe("");
  expect(shown(tick(phases, { by: "the next one" }).text)).toBe(shown(text));
  expect(shown(tick(phases, { by: "the next one" }).text)).toBe(shown(text));
});

test("the short tick form carries the code", () => {
  expect(expandNamedTick(["crew", "tick", SPEC, "--inspected", "ab12", "--controller", "c"])).toEqual(["crew", "tick", "--spec", SPEC, "--inspected", "ab12", "--controller", "c"]);
});
