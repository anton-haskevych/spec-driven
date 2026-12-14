import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { table } from "./parity-table";
import { importScanner, testFilesUnder } from "./real-git/scan";

const tests = realpathSync(import.meta.dir);
const spec = join(tests, "../../../../docs/specs/codex-runtime-support");
const matrix = readFileSync(join(spec, "workflow-parity.md"), "utf8");

const contracts = [
  "Native installation and upgrades", "Aliases, project guidance and overrides", "Seven agents", "Hooks",
  "Ordinary sessions", "Shared identity and transition", "Cross-host handoff", "Launch and worker control", "Release drift",
];

test("each inventory row names its remaining installed verification", () => {
  const plan = readFileSync(join(spec, "pr-opening.md"), "utf8");
  const groups = new Set(table(plan, "Installed acceptance by group").flatMap(row => row[0]!.split(", ")));
  const cross = table(matrix, "Cross-mode contracts");
  expect(cross.map(row => row[0]).sort()).toEqual(contracts.slice().sort());
  for (const section of ["Public modes", "Command families", "Packaged personas and skills", "Hook registrations", "Cross-mode contracts"]) {
    for (const row of table(matrix, section)) {
      expect(row.length, row[0]).toBe(4);
      expect(row.every(Boolean), row[0]).toBeTrue();
      const pending = /^Pending ([A-Z](?:, [A-Z])*) · .+/.exec(row[3]!);
      expect(pending, row[0]).toBeTruthy();
      for (const group of pending![1]!.split(", ")) expect(groups.has(group), row[0]).toBeTrue();
    }
  }
});

const outcomes = [
  ["3gc", "crew-tick", "crew-joined-refill-git", "1"],
  ["3p", "crew-launch", "selected-launch-cases", "2"],
  ["2q", "context-stored-runtime", "managed-target-approval", "1 / 2"],
  ["2r", "record-tick", "shared-phase-git", "1"],
  ["2s", "record-tick", "phase-publication-git", "1"],
  ["2t", "publish-merge-back", "reviewed-lane-cases", "1"],
  ["2u", "record-plan-changes", "question-coordination", "2"],
  ["2v", "record-plan-changes", "scoped-board", "1"],
  ["2w", "record-plan-changes", "scoped-record", "2"],
  ["4j", "pilot-workspace", "idea-promotion-request", "2"],
  ["4k", "pilot-workspace", "shared-review-cases", "1 / 2"],
  ["4l", "pilot-workspace", "planning-parity", "6 / 2"],
] as const;

test("CP1 keeps each registered workflow, input count, decision, actor, effect and private receipt visible", () => {
  const rows = table(matrix, "Private caller evidence");
  expect(rows.map(row => row[0]).sort()).toEqual(outcomes.map(row => row[0]).sort());
  const scanner = importScanner(tests);
  const collected = new Set(testFilesUnder(tests));
  for (const [id, suite, scenario, turns] of outcomes) {
    const row = rows.find(row => row[0] === id)!;
    expect(row.slice(1, 5), id).toEqual([suite, scenario, turns, "0"]);
    expect(row.length, id).toBe(8);
    expect(row.every(Boolean), id).toBeTrue();
    const ref = new RegExp("^\\[([0-9a-f]{8})\\]\\((research/phase-" + id + "/[a-z0-9-]+-results.md)\\)$").exec(row[7]!);
    expect(ref, id).toBeTruthy();
    expect(readFileSync(join(spec, ref![2]!), "utf8").trim(), id).not.toBeEmpty();
    const entry = join(tests, suite + ".git.test.ts");
    expect(collected.has(entry), id).toBeTrue();
    expect(scanner.reaches(entry, [join(tests, scenario + ".ts")]), id).toBeTrue();
  }
});

const syntax = (text: string) => parse(Lang.TypeScript, text).root();
const source = (name: string) => syntax(readFileSync(join(tests, name + ".ts"), "utf8"));
const suite = (name: string) => source(name + ".git.test");

function calls(root: SgNode, name: string) {
  return root.findAll({ rule: { kind: "call_expression" } }).filter(call =>
    call.field("function")?.text() === name && !call.ancestors().some(parent =>
      parent.kind() === "call_expression" && /^(?:test|describe)\.(?:skip|todo|only)/.test(parent.field("function")?.text() ?? "")));
}

function registered(root: SgNode, callback: string, title?: string) {
  return calls(root, callback).some(call => call.ancestors().some(parent => {
    if (parent.kind() !== "call_expression") return false;
    const callee = parent.field("function")?.text();
    if (callee !== "test" && !callee?.startsWith("test.each(")) return false;
    const args = parent.field("arguments")?.children().filter(child => child.isNamed());
    return (!title || args?.[0]?.text() === JSON.stringify(title))
      && call.ancestors().some(ancestor => ancestor.id() === args?.[1]?.id());
  }));
}

function members(root: SgNode, name: string) {
  const declarations = root.findAll({ rule: { kind: "variable_declarator" } });
  const value = declarations.find(node => node.field("name")?.text() === name)?.field("value");
  const array = value?.kind() === "as_expression" ? value.child(0) : value;
  return array?.children().filter(node => node.isNamed()).map(node =>
    node.kind() === "array" ? node.children().filter(item => item.isNamed())[1]?.text() : node.text()) ?? [];
}

function loopCalls(root: SgNode, list: string, callback: string) {
  return root.findAll({ rule: { kind: "for_in_statement" } }).some(loop => {
    const values = loop.field("right");
    const contains = values?.text() === list || values?.children().some(node => node.text() === list);
    return contains && registered(loop, callback);
  });
}

test("an unused import, skipped registration or disconnected callback cannot stand in for a board case", () => {
  const prefix = 'import { exactQuestion, other } from "./cases"; for (const check of ';
  const body = '[exactQuestion, other]) test("case", () => check(repo, fixture));';
  for (const change of [body.replace("exactQuestion, ", ""), body.replace("test(", "test.skip("),
    body.replace("check(repo", "other(repo"), body.replace('test("case",', 'test(check(),').replace("check(repo", "other(repo")]) {
    expect(loopCalls(syntax(prefix + change), "exactQuestion", "check")).toBeFalse();
  }
  expect(loopCalls(syntax('describe.skip("suite", () => { for (const check of ' + body + " });"), "exactQuestion", "check")).toBeFalse();
  expect(loopCalls(syntax(prefix + body), "exactQuestion", "check")).toBeTrue();
});

test("the collected Git suites still invoke their CP1 checks and scenario lists", () => {
  const board = suite("record-plan-changes");
  for (const scenario of ["exactQuestion", "gateQuestion", "...scopedCases", "...records"])
    expect(loopCalls(board, scenario, "check"), scenario).toBeTrue();
  expect(members(board, "records")).toEqual(expect.arrayContaining(["sourceReplay", "sourceReadback"]));
  expect(registered(board, "ideaCardRequest")).toBeTrue();
  expect(registered(board, "prStatusCommand")).toBeTrue();
  expect(members(source("scoped-board"), "scopedCases")).toContain("scopedBatch");
  expect(registered(suite("record-readers"), "runCodexObservation")).toBeTrue();

  const ticks = suite("record-tick");
  expect(loopCalls(ticks, "checkDirectPhase", "check")).toBeTrue();
  expect(registered(ticks, "checkPublication")).toBeTrue();
  expect(registered(suite("context-stored-runtime"), "managedOrientationChecks")).toBeTrue();

  expect(loopCalls(suite("pilot-workspace"), "planningEntryCases", "scenario")).toBeTrue();
  const planning = members(source("planning-prep-cases"), "planningEntryCases");
  expect(planning).toContain("...sharedReviewCases");
  const shared = source("shared-review-cases");
  const factory = calls(shared, "scenario").find(call => call.ancestors().some(node =>
    node.kind() === "variable_declarator" && node.field("name")?.text() === "sharedReviewCases"));
  expect(factory).toBeDefined();
  for (const name of ["planningParity", "researchOnly", "promoteRequestedIdea"])
    expect(planning).toContain(name);

  expect(calls(suite("crew-tick"), "joinedStartChecks")).toHaveLength(1);
  expect(calls(source("crew-joined-start-git"), "refillChecks")).toHaveLength(1);
  expect(registered(source("crew-joined-refill-git"), "cycle")).toBeTrue();
  expect(calls(suite("publish-merge-back"), "reviewedLaneCases")).toHaveLength(1);
  expect(registered(source("reviewed-lane-cases"), "race",
    "one lane request verifies the merged tree and closes once")).toBeTrue();
  expect(calls(suite("crew-launch"), "selectedLaunchCases")).toHaveLength(1);
  expect(registered(source("selected-launch-cases"), "f.launch",
    "CP1 launch delivers both selected rows once and recovers a lost second reply")).toBeTrue();
});
