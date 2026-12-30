import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { createTree } from "./tree";
import { loadedBy, pureRules, shipped, shippedAt, tools, writtenImports } from "./module-graph";
import { importScanner } from "./real-git/scan";

const scanner = importScanner(tools);

test.each(["cards/confirmed.ts", "board/card-rows.ts"])("%s reads origins without loading creation", entry => {
  for (const writer of ["cards/spec-card.ts", "cards/plans.ts"])
    expect(scanner.reaches(join(tools, entry), [join(tools, writer)]), entry + " loads " + writer).toBeFalse();
});

test.each(["plan/docs/spec-doc.ts", "plan/revision/history.ts"])("%s validates documents without scheduling or editing", entry => {
  const effects = ["plan/revision/priority.ts", "plan/ops/task.ts", "plan/ops/add.ts"];
  expect(scanner.reaches(join(tools, entry), effects.map(path => join(tools, path)))).toBeFalse();
});

test("no shipped module loads itself through another module", () => {
  expect(shipped.filter(file => scanner.reaches(file, [file]))).toEqual([]);
});

test("a helper cannot hide editing with a folded import, or launch with require", () => {
  const tree = createTree();
  try {
    const rule = tree.write("rule.ts", 'export { run } from "./helper";');
    tree.write("helper.ts", 'import type { Fact } from "./facts"; export const run = () => [import("./" + "plan/ops/edit"), require("./launch/start")];');
    tree.write("plan/ops/edit.ts", "export const edit = 1;");
    tree.write("launch/start.ts", "export const launch = 1;");
    tree.write("facts.ts", "export type Fact = string;");
    const root = realpathSync(tree.root);
    const direct = writtenImports(join(root, "helper.ts"));
    expect(direct).toContain(relative(tools, join(root, "plan/ops/edit.ts")));
    const reached = loadedBy(realpathSync(rule)).map(module => relative(root, module.file));
    expect(reached).not.toContain("facts.ts");
    expect(reached.filter(isEffect).sort()).toEqual(["launch/start.ts", "plan/ops/edit.ts"]);
  } finally { tree.cleanup(); }
});

const actions = /^(crew|pr)\/actions\//;
const revision = /^plan\/revision\/(?!history\.|priority\.)/;
// Whoever reads the board plans what waits on this computer, so it loads how a saved plan, revision or registration is applied. That is no workflow:
// it knows no Git, files or hub.
const planner = /^(?:plan\/revision\/(?:saved-revision|steps|transfer|changes|reasons|record-ops|decision|approvals)|plan\/saved-new-plan|sessions\/registration)\./;
const launch = /^(launch\/(?!title\.)|crew\/(actions\/launch|launch-ports|worker-ports)|commands\/crew\/(launch|crew-launcher|crew-workers))/;

function isEffect(path: string) {
  return actions.test(path) || revision.test(path) || launch.test(path)
    || /^(commands|hooks|plan\/ops|hub|sync|publish|record|runtime\/(claude|codex))\//.test(path);
}

function reaches(entry: string, forbidden: (path: string) => boolean) {
  return loadedBy(entry).map(({ file }) => relative(tools, file)).filter(forbidden)
    .map(path => relative(tools, entry) + " loads " + path);
}

test("pure rules never reach an editor, workflow, adapter or entry through helpers", () => {
  expect(shippedAt(pureRules).flatMap(rule => reaches(rule, path => path !== relative(tools, rule) && isEffect(path)))).toEqual([]);
});

test("workflows cannot reach one another through a helper", () => {
  const workflows = [/^crew\/actions\//, /^pr\/actions\//, revision];
  for (const owner of workflows) {
    const foreign = (path: string) => !planner.test(path) && workflows.some(other => other !== owner && other.test(path));
    expect(shippedAt(owner).flatMap(entry => reaches(entry, foreign))).toEqual([]);
  }
});

test("applying a saved plan, revision or registration needs no Git, files, hub or sender", () => {
  const outside = (path: string) => /^(hub|sync|publish|commands|hooks|launch)\/|^plan\/(read-plans|revision\/(save|save-here|preview|view|files|assignments|receipt|authority))\.ts$|^record\/(read|ref|changes-here|save-change)\.ts$/.test(path);
  expect(shippedAt(planner).flatMap(entry => reaches(entry, outside))).toEqual([]);
});

test("previews cannot reach launch or apply through a helper", () => {
  const execution = (path: string) => launch.test(path) || path === "plan/revision/save.ts" || path === "publish/revision.ts";
  expect(reaches(join(tools, "plan/revision/preview.ts"), execution)).toEqual([]);
  for (const entry of ["preview-crew", "proposed-readiness"])
    expect(reaches(join(tools, "commands/crew/" + entry + ".ts"), execution)).toEqual([]);
});
