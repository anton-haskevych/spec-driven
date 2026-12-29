import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createTree } from "./tree";
import { loadedBy, pureRules, shipped, shippedAt, tools } from "./module-graph";
import { importScanner, runtimeImports } from "./real-git/scan";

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
    const edit = tree.write("plan/ops/edit.ts", "export const edit = 1;");
    const launch = tree.write("launch/start.ts", "export const launch = 1;");
    const facts = tree.write("facts.ts", "export type Fact = string;");
    const reached = loadedBy(rule).map(module => module.file);
    expect(reached).toContain(edit);
    expect(reached).toContain(launch);
    expect(reached).not.toContain(facts);
    expect(reached.map(file => relative(tree.root, file)).filter(isEffect).sort()).toEqual(["launch/start.ts", "plan/ops/edit.ts"]);
  } finally { tree.cleanup(); }
});

const actions = /^(crew|pr)\/actions\//;
const revision = /^plan\/revision\/(?!history\.|priority\.)/;
const launch = /^(launch\/(?!title\.)|crew\/(actions\/launch|launch-ports|worker-ports)|commands\/crew\/(launch|crew-workers))/;

function isEffect(path: string) {
  return actions.test(path) || revision.test(path) || launch.test(path)
    || /^(commands|hooks|plan\/ops|hub|sync|publish|record|runtime\/(claude|codex))\//.test(path);
}

function reaches(entry: string, forbidden: (path: string) => boolean, imports?: string[]) {
  return loadedBy(entry, imports).map(({ file }) => relative(tools, file)).filter(forbidden)
    .map(path => relative(tools, entry) + " loads " + path);
}

test("pure rules never reach an editor, workflow, adapter or entry through helpers", () => {
  expect(shippedAt(pureRules).flatMap(rule => reaches(rule, path => path !== relative(tools, rule) && isEffect(path)))).toEqual([]);
});

test("workflows cannot reach one another through a helper", () => {
  const workflows = [/^crew\/actions\//, /^pr\/actions\//, revision];
  for (const owner of workflows) {
    const foreign = (path: string) => workflows.some(other => other !== owner && other.test(path));
    expect(shippedAt(owner).flatMap(entry => reaches(entry, foreign))).toEqual([]);
  }
});

test("previews cannot reach launch or apply through a helper", () => {
  const execution = (path: string) => launch.test(path) || path === "plan/revision/save.ts";
  expect(reaches(join(tools, "plan/revision/preview.ts"), execution)).toEqual([]);
  const entry = join(tools, "commands/crew/preview-crew.ts");
  const source = readFileSync(entry, "utf8");
  // Phase 6 splits observation from worker construction. Retire this one import with seenNow.
  const observation = 'import { seenNow } from "./crew-workers";';
  expect(source).toContain(observation);
  expect(reaches(entry, execution, runtimeImports(entry, source.replace(observation, "")))).toEqual([]);
});
