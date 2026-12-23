import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { directCrew } from "../commands/crew/direct";
import { phaseCommand } from "../commands/phase";
import { planCommand } from "../commands/plan";
import { crewRequest } from "../runtime/codex/crew-request";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { controllerToken, withState } from "../crew/run-state";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeCheckout, joinDeps, phaseDeps } from "./command-deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env } from "./crew-tick-fast";
import { claim } from "./factories";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { joinedFiles, withSettings } from "./tree";

let tree: ReturnType<typeof crewTree>;
beforeEach(() => { tree = crewTree(); });
afterEach(() => tree.cleanup());

// The check of the live service sits in the phase that has to ship first, with its approval and the switch behind it.
const PHASES = [
  phaseDoc({ id: "11", pr: "A", gate: "outward", tasks: [task({ id: "11.1", text: "Build the reader", done: true, evidence: "a".repeat(40) }),
    task({ id: "11.2", text: "Test it with Playwright" }), task({ id: "11.3", text: "Gate: read live data", gate: true }), task({ id: "11.4", text: "Verify the deployed reader" })] }),
  phaseDoc({ id: "11a", code: false, needsDeployed: ["11"], tasks: [] }),
  phaseDoc({ id: "12", pr: "B", needs: ["11"] }),
];
const MOVE = { moveTasks: { fromPhase: "11", toPhase: "11a", tasks: ["11.3", "11.4"] } };
const RETARGET = { setPhase: { phase: "12", fields: { needs: ["11a"] } } };

function crew(phases: PhaseDoc[] = PHASES, spec: object = { specBranch: { cutFrom: "main", shipAlone: ["A"] } }) {
  withSettings(tree);
  tree.write(".git/HEAD", "");
  joinedFiles(tree, phases);
  const root = realpathSync(tree.root);
  const checkout = fakeCheckout({ commonDir: join(root, ".git"), answers: [[["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}]] });
  seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, ...spec }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#11:11.3", question: "May it read live data?" }) });
  const deps = { ...fastCrewDeps(root, { env }), seams: checkout.seams };
  const direct = (token: string, ...command: string[]) => directCrew(root, ["--spec", "alpha", token, ...command], deps, args => planCommand(root, args.slice(1), joinDeps(checkout)));
  const revise = (token: string, changes: object[]) => direct(token, "plan", "revise", "alpha", "--file", tree.write("changes.json", JSON.stringify({ planVersion: 1, changes })));
  const apply = (token: string, preview: string) => direct(token, "plan", "revise", "alpha", "--file", tree.write("preview.json", preview), "--apply");
  return { ...checkout, root, direct, revise, apply, phase: (id: string) => docOf(checkout.record, phaseDocPath("alpha", id)) as PhaseDoc };
}

test("the current overseer moves a deployed check out of the release it blocks, whole and in one write", async () => {
  const path = tree.run({ spec: "alpha" });
  const token = controllerToken(readFileSync(path, "utf8"));
  const { revise, apply, phase, record } = crew();
  const before = record.tip;
  expect(await revise("stale", [MOVE, RETARGET])).toContain("controller changed");
  const preview = await revise(token, [MOVE, RETARGET]);
  expect(record.tip).toBe(before);
  expect(await apply(token, preview)).toContain("confirmed");
  expect(phase("11").tasks.map(({ id, done }) => [id, done])).toEqual([["11.1", true], ["11.2", false]]);
  expect(phase("11").gate).toBeUndefined();
  expect(phase("11a")).toMatchObject({ gate: "outward", needsDeployed: ["11"], tasks: [{ id: "11.3", done: false }, { id: "11.4", done: false }] });
  expect(phase("12").needs).toEqual(["11a"]);
  expect(docOf(record, questionDocPath("alpha", "q1"))).toMatchObject({ about: "alpha#11a:11.3" });
  expect(docOf(record, questionDocPath("alpha", "q1"))).not.toHaveProperty("answer");
  // An older clone could replay a queued commit into the moved check, so this plan is closed to it.
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 5, planVersion: 2 });
  const landed = record.tip;
  expect(await apply(token, preview)).toContain("confirmed");
  expect(record.tip).toBe(landed);
});

test("an approval never moves apart from its work, its wait or the people waiting for it", async () => {
  const token = controllerToken(readFileSync(tree.run({ spec: "alpha" }), "utf8"));
  const { revise, record } = crew();
  expect(await revise(token, [MOVE])).toContain("phase 12 waited for it");
  expect(await revise(token, [{ moveTasks: { ...MOVE.moveTasks, tasks: ["11.3"] } }, RETARGET])).toContain("11.3, 11.4 must move with it");
  expect(await revise(token, [{ setPhase: { phase: "11a", fields: { needsDeployed: [] } } }, MOVE, RETARGET])).toContain("must wait for phase 11");
  seedRecord(record, { [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#11" }) });
  expect(await revise(token, [MOVE, RETARGET])).toMatch(/whole phase|Conflicting open/);
  seedRecord(record, { [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#11", answer: { text: "ok", by: "A", at: "now" } }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#11:11.3", answer: { text: "Yes", by: "Anton", at: "now" } }) });
  expect(await revise(token, [MOVE, RETARGET])).toContain("answered approval");
  tree.write(".git/spec-board/claims/alpha#11.json", JSON.stringify(claim({ phase: "11" })));
  expect(await revise(token, [{ changeTask: { phase: "11", action: "add", texts: ["More"] } }])).toContain("assigned");
  expect((docOf(record, specDocPath("alpha")) as { planVersion: number }).planVersion).toBe(1);
});

test("before the start the same correction needs no controller, and gives way to any owner", async () => {
  const { revise, apply, phase } = crew(PHASES, {});
  const preview = await revise("--before-start", [MOVE, RETARGET]);
  expect(await apply("--before-start", preview)).toContain("confirmed");
  expect(phase("12").needs).toEqual(["11a"]);
  tree.run({ spec: "alpha" });
  expect(await revise("--before-start", [RETARGET])).toContain("already has a run");
});

test("a Codex overseer reaches the same route, for its own spec only", () => {
  const request = (...command: string[]) => crewRequest(ordinaryRequest(["spec", "oversee alpha", "sha256:" + "a".repeat(64), "--", ...command], tree.root)).args;
  const revise = ["crew", "direct", "--spec", "alpha", "--before-start", "plan", "revise", "alpha", "--file", "changes.json"];
  expect(request(...revise)).toEqual(revise);
  expect(() => request("crew", "direct", "--spec", "beta", "--before-start", "plan", "show", "beta")).toThrow();
  expect(() => request("plan", "revise", "alpha", "--file", "changes.json")).toThrow("crew direct");
});

test("a plan another machine already started is not corrected as if it were new", async () => {
  expect(await crew().revise("--before-start", [MOVE, RETARGET])).toContain("already started");
});

test("the overseer's route covers its own plan and a paused run stays paused", async () => {
  const path = tree.run({ spec: "alpha" });
  await Bun.write(path, withState(readFileSync(path, "utf8"), "stood-down"));
  const text = readFileSync(path, "utf8");
  const { direct } = crew();
  const token = controllerToken(text);
  expect(await direct(token, "plan", "show", "beta")).toContain("invalid target");
  expect(await direct(token, "plan", "revise", "alpha", "--file", "x.json", "--also", "beta")).toContain("invalid target");
  expect(await direct(token, "plan", "apply", "alpha", "--file", "x.json")).toContain("invalid target");
  expect(await direct(token, "plan", "show", "alpha")).toContain("11.3 pending");
  expect(readFileSync(path, "utf8")).toBe(text);
});

test("a single edit can't strand a question or add work to a deployed phase, and can move open work out of one", async () => {
  const shipped = phaseDoc({ id: "13", deployed: "2026-12-01", tasks: [task({ id: "13.1", done: true }), task({ id: "13.2", text: "Added late" })] });
  const { runner, seams, phase, root } = crew([...PHASES, shipped, phaseDoc({ id: "14" })]);
  const edit = (...args: string[]) => phaseCommand(root, args, phaseDeps({ runner, seams, env: {} }));
  expect(await edit("move", "alpha", "11.3", "--to", "14")).toContain("q1 still asks about 11.3");
  expect(await edit("task", "alpha", "11", "--drop", "11.3")).toContain("q1 still asks");
  expect(await edit("task", "alpha", "13", "--add", "More")).toContain("phase add --after 13");
  expect(await edit("move", "alpha", "13.2", "--to", "14")).toContain("13.2");
  expect(phase("13").tasks.map(({ id }) => id)).toEqual(["13.1"]);
});
