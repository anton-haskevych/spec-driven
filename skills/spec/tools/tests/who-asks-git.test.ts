import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import questions from "../../../../lint/merge-questions.json";
import plans from "../../../../lint/retried-plans.json";
import type { MergeEvidence } from "../plan/delivery-history";
import { keptEvidence } from "../plan/merge-evidence";
import { mergeProofPlan, type MergedPr } from "../plan/merge-proof";
import { continuePlan } from "../plan/ops/continue-branch";
import { prSyncPlan } from "../plan/pr-sync";
import type { SpecEvidence } from "../plan/spec-evidence";
import { writeSpecs } from "../plan/write-specs";
import { writeRecord, type WriteOptions } from "../record/write";
import { lintTools } from "./lint-config";
import { tools } from "./module-graph";

// What cost the computer on 2026-12-31: many places asked Git whether work merged, and a board write asked inside its retry.

const HELPER = 'import { contains } from "../core/contains-commit"; contains(git, tip, sha);';
const WRITE = 'import { writeRecord } from "../record/write"; ';

const ASKS_ABOUT_MERGES: Record<string, string> = {
  "board/helper.ts": 'import { gitMergeEvidence } from "../plan/merge-evidence"; gitMergeEvidence(git, branch);',
  "sync/alias.ts": 'import { gitAncestry as older } from "../plan/merge-evidence"; older(git);',
  "sync/all.ts": 'import * as evidence from "../plan/merge-evidence"; evidence.localHeads(git);',
  "crew/again.ts": 'export { provenIn } from "../core/contains-commit";',
  "crew/commit.ts": HELPER,
  "sync/words.ts": 'git.run(["merge-base", "--is-ancestor", sha, tip]);',
  "board/branches.ts": "runner.run([\"git\", \"branch\", `--merged=${tip}`]);",
  // Its own commits are its business, merged work isn't.
  "publish/evidence.ts": 'import { evidenceBySpec } from "../plan/spec-evidence"; evidenceBySpec(git, main);',
};

const ASKS_IN_A_PLAN: Record<string, string> = {
  "sync/inline.ts": WRITE + 'writeRecord(port, (view) => git.run(["rev-parse", "HEAD"]).code ? { unchanged: true } : plan(view), options);',
  "sync/stamped.ts": WRITE + 'writeRecord(port, stamp((view) => { const main = pinDefault(git); return plan(view, main); }), options);',
  "sync/named.ts": WRITE + 'const now = () => gitAt(root, runner).out(["status"]); const edit = (view) => plan(view, now()); writeRecord(port, edit, options);',
  "sync/typed.ts": 'import type { RecordPlan } from "../record/write"; export const edit = (world: World): RecordPlan => (view) => plan(view, world.git.out(["status"]));',
  "sync/made.ts": WRITE + 'const earlier = acceptance(port, gitHistory(git, port)); writeRecord(port, (view) => earlier(view), options);',
  "sync/handed.ts": WRITE + 'writeRecord(port, (view) => plan(view, listClaims(git)), options);',
  "sync/many.ts": 'import { writeSpecs } from "../plan/write-specs"; writeSpecs(port, specs, (spec) => (view) => plan(view, networkGit(git).run([spec])));',
  "sync/waved.ts": 'import { forSomebodyWaiting, writeRecord } from "../record/write"; writeRecord(port, forSomebodyWaiting(plan), options);',
};

const QUIET = "export const quiet = 1;", WAITING = { plans: 1, why: "somebody waits" };
const refused = lintTools({ ...ASKS_ABOUT_MERGES, ...ASKS_IN_A_PLAN, "crew/quiet.ts": QUIET, "crew/quick.ts": QUIET },
  { merged: { "crew/quiet.ts": "did it land" }, retried: { "crew/quick.ts": WAITING } });
const saidOf = (file: string) => refused.output.split("\n").filter((line) => line.includes(`/tools/${file}:`)).join("\n");

test.each(Object.keys(ASKS_ABOUT_MERGES))("a new %s that asks Git whether something merged is told who owns the answer", (file) => {
  expect(saidOf(file)).toContain("plan/git-answers.ts");
});

test.each(Object.keys(ASKS_IN_A_PLAN))("%s asks Git in the plan of a board write, and is told to ask before", (file) => {
  expect(saidOf(file)).toContain("before the write");
});

test("who no longer asks comes off the list", () => {
  expect(saidOf("crew/quiet.ts")).toContain("lint/merge-questions.json");
  expect(saidOf("crew/quick.ts")).toContain("lint/retried-plans.json");
});

test("kept answers, a push of one's own, what was read before the write and a listed file pass", () => {
  const passed = lintTools({
    "board/kept.ts": 'import { evidenceFrom } from "../plan/merge-evidence"; import type { gitMergeEvidence } from "../plan/merge-evidence"; export const seen = (stored: never): ReturnType<typeof gitMergeEvidence> => evidenceFrom(stored);',
    "publish/arrived.ts": 'git.run(["merge-base", "--is-ancestor", sha, "FETCH_HEAD"]);',
    "publish/commit.ts": HELPER,
    "crew/own-name.ts": 'import { contains } from "./ranges"; contains(1, 2);',
    "crew/ranges.ts": "export const contains = (a: number, b: number) => a > b;",
    "crew/listed.ts": HELPER,
    "sync/gathered.ts": WRITE + 'const claims = listClaims(git), here = commits.filter((commit) => git.run(["cat-file", "-e", commit]).code === 0); writeRecord(port, (view) => plan(view, claims, here.length), options);',
    "sync/stamped.ts": WRITE + "writeRecord(port, stampedBy(git, env, root, now)(plan), options);",
    "sync/port.ts": WRITE + 'writeRecord({ ...port, push: (commit) => git.run(["status", commit]) }, (view) => plan(view), options);',
    "sync/given.ts": WRITE + 'export function send(git: Git, plan: RecordPlan) { git.run(["status"]); return writeRecord(port, plan, options); }',
    "sync/read-first.ts": 'import type { RecordPlan } from "../record/write"; export function edit(git: Git): RecordPlan { const main = git.out(["status"]); return (view) => plan(view, main); }',
    "sync/listed.ts": WRITE + "writeRecord(port, (view) => plan(view, git), options);",
  }, { merged: { "crew/listed.ts": "does the lane have it" }, retried: { "sync/listed.ts": WAITING } });
  expect(passed.status, passed.output).toBe(0);
});

declare const port: Parameters<typeof writeRecord>[0], options: WriteOptions, asking: MergeEvidence, evidence: SpecEvidence, merged: MergedPr[];
declare const cut: Parameters<typeof continuePlan>[0], plan: Parameters<typeof continuePlan>[1], stored: Parameters<typeof keptEvidence>[0];

// `bun check` reads this. Nothing here runs.
test("a board write takes no plan whose evidence asks, however it got there", () => {
  void (() => [
    // @ts-expect-error as the job did that ran away
    writeRecord(port, mergeProofPlan(merged, asking), options),
    // @ts-expect-error
    writeRecord(port, (view) => mergeProofPlan(merged, asking)(view), options),
    // @ts-expect-error
    writeSpecs(port, ["a"], (spec) => mergeProofPlan(merged, evidence.asking(spec).evidence)),
    // @ts-expect-error
    writeSpecs(port, ["a"], (spec) => prSyncPlan([], evidence.asking(spec).isAncestor)),
    // @ts-expect-error
    writeRecord(port, continuePlan(cut, plan, [], undefined, asking), options),
    writeRecord(port, mergeProofPlan(merged, keptEvidence(stored)), options),
    writeSpecs(port, ["a"], (spec) => prSyncPlan([], evidence.kept(spec).isAncestor)),
    writeRecord(port, continuePlan(cut, plan, []), options),
  ]);
});

test("each listed file is there, and says what for", () => {
  expect(Object.keys({ ...questions, ...plans }).filter((path) => !existsSync(join(tools, path)))).toEqual([]);
  expect([...Object.values(questions), ...Object.values(plans).map(({ why }) => why)].filter((why) => !why.trim())).toEqual([]);
});
