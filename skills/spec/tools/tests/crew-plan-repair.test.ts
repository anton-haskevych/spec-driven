import { gitAt } from "../core/git";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { directWork } from "../commands/crew/direct-crew";
import { phaseCommand } from "../commands/phase";
import { planCommand } from "../commands/plan";
import type { CrewRun } from "../crew/rules/crews";
import { crewsAt, hubFolder, valueOf } from "./hub-fixture";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeCheckout, joinDeps, phaseDeps } from "./command-deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, OWN } from "./crew-tick-fast";
import { claim } from "./factories";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { joinedFiles, withSettings } from "./tree";

let tree: ReturnType<typeof crewTree>, hub: ReturnType<typeof hubFolder>;
beforeEach(() => { tree = crewTree(); hub = hubFolder(); });
afterEach(() => { forgetClaims(gitAt(tree.root, crew().runner)); tree.cleanup(); hub[Symbol.dispose](); });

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
  const checkout = fakeCheckout({ commonDir: join(root, ".git"), answers: [[["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}], [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }]] });
  seedRecord(checkout.record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, ...spec }),
    ...(phases.some(p => p.id === "11") && { [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#11:11.3", question: "May it read live data?" }) }) });
  const deps = { ...fastCrewDeps(root, { env }), seams: checkout.seams };
  const crews = crewsAt(hub.open(), join(root, ".git"));
  const started = (more: Partial<CrewRun> = {}) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [{ id: "r", project: crews.project, commonDir: crews.commonDir, spec: "alpha", overseer: OWN, runner: "anton", state: "running", workers: 1, babysitters: 1, startedAt: 1, ...more }] } })));
  const direct = (...command: string[]) => directWork(root, ["--spec", "alpha", ...command], crews, deps, args => planCommand(root, args.slice(1), joinDeps(checkout)));
  const revise = (changes: object[]) => direct("plan", "revise", "alpha", "--file", tree.write("changes.json", JSON.stringify({ planVersion: 1, changes })));
  const apply = (preview: string) => direct("plan", "revise", "alpha", "--file", tree.write("preview.json", preview), "--apply");
  return { ...checkout, root, crews, started, direct, revise, apply, phase: (id: string) => docOf(checkout.record, phaseDocPath("alpha", id)) as PhaseDoc };
}

test("review can distinguish unsorted no-code work and see live tasks beyond the first phase", async () => {
  const later = phaseDoc({ ...PHASES[1], tasks: [task({ id: "11a.1", text: "Activate the pilot" })] });
  const { direct } = crew([PHASES[0]!, later, PHASES[2]!], {});
  const show = (...args: string[]) => direct("plan", "show", "alpha", ...args, "--json");
  expect(JSON.parse(await show()).phases).toMatchObject([{ code: true }, { code: false }, { code: true }]);
  const selected = JSON.parse(await show("--phase", "11a"));
  expect(selected.phases).toMatchObject([{ id: "11a", code: false, edges: { needsDeployed: ["11"] }, tasks: [{ text: "Activate the pilot" }] }]);
});

test("the current overseer moves a deployed check out of the release it blocks, whole and in one write", async () => {
  const { started, revise, apply, phase, record } = crew();
  const before = record.tip;
  started({ overseer: "somebody" });
  expect(await revise([MOVE, RETARGET])).toContain("another session took this crew over");
  started();
  const preview = await revise([MOVE, RETARGET]);
  expect(record.tip).toBe(before);
  expect(await apply(preview)).toContain("confirmed");
  expect(phase("11").tasks.map(({ id, done }) => [id, done])).toEqual([["11.1", true], ["11.2", false]]);
  expect(phase("11").gate).toBeUndefined();
  expect(phase("11a")).toMatchObject({ gate: "outward", needsDeployed: ["11"], tasks: [{ id: "11.3", done: false }, { id: "11.4", done: false }] });
  expect(phase("12").needs).toEqual(["11a"]);
  expect(docOf(record, questionDocPath("alpha", "q1"))).toMatchObject({ about: "alpha#11a:11.3" });
  expect(docOf(record, questionDocPath("alpha", "q1"))).not.toHaveProperty("answer");
  // An older clone could replay a queued commit into the moved check, so this plan is closed to it.
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 5, planVersion: 2 });
  const landed = record.tip;
  expect(await apply(preview)).toContain("confirmed");
  expect(record.tip).toBe(landed);
});

test("an approval never moves apart from its work, its wait or the people waiting for it", async () => {
  const { started, revise, record, runner } = crew();
  started();
  expect(await revise([MOVE])).toContain("phase 12 waited for it");
  expect(await revise([{ moveTasks: { ...MOVE.moveTasks, tasks: ["11.3"] } }, RETARGET])).toContain("11.3, 11.4 must move with it");
  expect(await revise([{ setPhase: { phase: "11a", fields: { needsDeployed: [] } } }, MOVE, RETARGET])).toContain("must wait for phase 11");
  seedRecord(record, { [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#11" }) });
  expect(await revise([MOVE, RETARGET])).toMatch(/whole phase|Conflicting open/);
  seedRecord(record, { [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#11", answer: { text: "ok", by: "A", at: "now" } }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#11:11.3", answer: { text: "Yes", by: "Anton", at: "now" } }) });
  expect(await revise([MOVE, RETARGET])).toContain("answered approval");
  holdInHub(gitAt(tree.root, runner), claim({ phase: "11" }));
  expect(await revise([{ changeTask: { phase: "11", action: "add", texts: ["More"] } }])).toContain("assigned");
  expect((docOf(record, specDocPath("alpha")) as { planVersion: number }).planVersion).toBe(1);
});

test("before the start the same correction needs no crew, and gives way to one", async () => {
  const { started, revise, apply, phase } = crew(PHASES, {});
  const preview = await revise([MOVE, RETARGET]);
  expect(await apply(preview)).toContain("confirmed");
  expect(phase("12").needs).toEqual(["11a"]);
  started({ overseer: "somebody" });
  expect(await revise([RETARGET])).toContain("another session took this crew over");
});

test("a plan another machine already started is not corrected as if it were new", async () => {
  expect(await crew().revise([MOVE, RETARGET])).toContain("was started already");
});

test("the overseer's route covers its own plan and a paused run stays paused", async () => {
  const { started, direct, crews } = crew();
  started({ state: "paused" });
  expect(await direct("plan", "show", "beta")).toStartWith("usage: crew direct");
  expect(await direct("plan", "revise", "alpha", "--file", "x.json", "--also", "beta")).toStartWith("usage: crew direct");
  expect(await direct("plan", "apply", "alpha", "--file", "x.json")).toStartWith("usage: crew direct");
  expect(await direct("plan", "show", "alpha")).toContain("11.3 pending");
  expect(crews.store.read().runs).toMatchObject([{ state: "paused", overseer: OWN }]);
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

test("only a change to commit proof raises the affected spec's writer layout", async () => {
  const { runner, seams, phase, root, record } = crew([phaseDoc({ work: "setup", code: false }), phaseDoc({ id: "2" })], {});
  const edit = (...args: string[]) => phaseCommand(root, args, phaseDeps({ runner, seams, env: {} }));
  expect(await edit("set", "alpha", "1", "--work", "ask")).toContain("work ask");
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 4 });
  expect(await edit("set", "alpha", "1", "--work", "code")).toContain("work code");
  expect(phase("1")).toMatchObject({ work: "code", code: true });
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 7 });
});

test("merged work and completed evidence cannot cross the code boundary", async () => {
  const merged = { head: "a".repeat(40), mergedSha: "b".repeat(40), number: 2, tasks: ["2.1"] };
  const { runner, seams, root, record, revise } = crew([
    phaseDoc({ code: false, tasks: [task({ done: true, evidence: "switched on" })] }),
    phaseDoc({ id: "2", merges: [merged] }),
  ], {});
  const before = record.tip;
  const edit = (...args: string[]) => phaseCommand(root, args, phaseDeps({ runner, seams, env: {} }));
  expect(await edit("move", "alpha", "1.1", "--to", "2")).toContain("completed");
  expect(await edit("set", "alpha", "2", "--work", "setup")).toContain("merged code");
  expect(await revise([{ setPhase: { phase: "1", fields: { work: "code" } } }])).toContain("completed");
  expect(record.tip).toBe(before);
});

test("a pending design approval moves before implementation with its bound question", async () => {
  const source = phaseDoc({ id: "11", work: "code", gate: "design", tasks: [
    task({ id: "11.3", text: "Gate: Agree design", gate: true }), task({ id: "11.4", text: "Implement" }),
  ] });
  const design = phaseDoc({ id: "11a", code: false, work: "design" });
  const { revise, apply, phase, record, runner, seams, root } = crew([source, design, PHASES[2]!], {});
  const before = record.tip;
  const move = { moveTasks: { ...MOVE.moveTasks, tasks: ["11.3"] } };
  const wait = { setPhase: { phase: "11", fields: { needs: ["11a"] } } };
  expect(await revise([move])).toContain("must wait");
  expect(await revise([move, wait, { setPhase: { phase: "11a", fields: { needsMerged: ["11"] } } }])).toContain("cycle");
  expect(await revise([MOVE, wait])).toContain("implementation");
  expect(record.tip).toBe(before);
  const guide = await Bun.file(new URL("../../references/plan-changes.md", import.meta.url)).text();
  const example = guide.split("### Move a pending design approval")[1]?.split("```json")[1]?.split("```")[0];
  if (!example) throw Error("Missing design approval revision");
  expect(await apply(await revise(JSON.parse(example).changes))).toContain("confirmed");
  expect(phase("11")).toMatchObject({ needs: ["11a"], tasks: [source.tasks[1]] });
  expect(phase("11").gate).toBeUndefined();
  expect(phase("11a")).toMatchObject({ gate: "design", tasks: [design.tasks[0], source.tasks[0]] });
  expect(docOf(record, questionDocPath("alpha", "q1"))).toMatchObject({ about: "alpha#11a:11.3" });
  expect(docOf(record, questionDocPath("alpha", "q1"))).not.toHaveProperty("answer");
  seedRecord(record, { [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#11a:11.3", answer: { text: "yes", by: "A", at: "now" } }) });
  const answered = record.tip;
  expect(await phaseCommand(root, ["move", "alpha", "11.3", "--to", "11"], phaseDeps({ runner, seams, env: {} }))).toContain("answered");
  expect(record.tip).toBe(answered);
});

test("a producer kind edit rechecks incoming cross-spec ranges on the final graph", async () => {
  const { runner, seams, root, record, phase } = crew([phaseDoc(), phaseDoc({ id: "2" })], {});
  const edit = (...args: string[]) => phaseCommand(root, args, phaseDeps({ runner, seams, env: {} }));
  const consumer = phaseDoc({ needsMerged: ["alpha#1-2"] });
  const before = seedRecord(record, joinedDocs("beta", [consumer], { layout: 4 }));
  expect(await edit("set", "alpha", "2", "--work", "setup")).toContain("alpha#1-2");
  expect(record.tip).toBe(before);
  expect(phase("2").code).toBe(true);
  seedRecord(record, joinedDocs("beta", [phaseDoc({ work: "ask", code: false })], { layout: 4 }));
  expect(await edit("set", "alpha", "2", "--needs", "beta#1")).toContain("why");
  expect(await edit("set", "alpha", "2", "--needs", "beta#1", "--why", "beta#1=recipient")).toContain("saved here");
  expect(phase("2").why).toEqual({ "beta#1": "recipient" });
  expect(await edit("set", "alpha", "2", "--needs", "missing#1")).toContain("unresolved");
});

test("a revision can split a mixed external release range in either edit order", async () => {
  const { runner, seams, record, root } = crew([phaseDoc(), phaseDoc({ id: "2" })], {});
  const beta = [phaseDoc({ needsMerged: ["alpha#1-2"] })];
  joinedFiles(tree, beta, "beta");
  const before = seedRecord(record, joinedDocs("beta", beta, { layout: 4 }));
  const change = { setPhase: { phase: "2", fields: { work: "setup" } } };
  const explain = { setPhase: { fromSpec: "beta", phase: "1", fields: {
    needsMerged: ["alpha#1"], needs: ["alpha#2"], why: { "alpha#2": "account" },
  } } };
  const preview = (changes: object[]) => planCommand(root, ["revise", "alpha", "--file", tree.write("c.json", JSON.stringify({ planVersion: 1, changes })), "--also", "beta"], joinDeps({ runner, seams }));
  expect(await preview([change])).toContain("use needs");
  for (const edits of [[change, explain], [explain, change]]) {
    const result = JSON.parse(await preview(edits));
    expect(result.affected[1].after).toMatchObject(explain.setPhase.fields);
  }
  expect(record.tip).toBe(before);
});

test("phase add sends the kind and the reason for a setup wait together", async () => {
  const { runner, seams, root, phase } = crew([phaseDoc({ work: "setup", code: false })], {});
  const args = ["add", "alpha", "Import", "--work", "code", "--needs", "1", "--why", "1=CSV headers", "--task", "Read rows"];
  expect(await phaseCommand(root, args, phaseDeps({ runner, seams, env: {} }))).toContain("saved here");
  expect(phase("2")).toMatchObject({ code: true, work: "code", needs: ["1"], why: { "1": "CSV headers" } });
});

test("a file phase validates release waits against current joined work", async () => {
  const { runner, seams, root } = crew([phaseDoc({ work: "setup", code: false }), phaseDoc({ id: "2" })], {});
  tree.spec("beta", {
    "progress.md": "- [ ] Phase 1 — Build → `phases/phase-1.md`\n",
    "phases/phase-1.md": "---\nwork: code\nneeds: []\n---\n- [ ] Build\n",
  });
  const set = (ref: string) => phaseCommand(root, ["set", "beta", "1", "--needs-merged", ref], phaseDeps({ runner, seams, env: {} }));
  expect(await set("alpha#1")).toContain("use needs");
  expect(await set("alpha#2")).toContain("needs alpha#2 merged");
});

test("a confirmed revision protects a setup task newly requiring a commit in the same write", async () => {
  const { revise, apply, record, phase } = crew([phaseDoc({ work: "setup", code: false })], {});
  const before = record.tip;
  const preview = await revise([{ setPhase: { phase: "1", fields: { work: "code" } } }]);
  expect(record.tip).toBe(before);
  expect(await apply(preview)).toContain("confirmed");
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 7, planVersion: 2 });
  expect(phase("1")).toMatchObject({ work: "code", code: true, tasks: [{ id: "1.1", done: false }] });
  expect(docOf(record, META_PATH)).toEqual({ layout: BOARD_LAYOUT });
});
