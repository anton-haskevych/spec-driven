import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { importScanner } from "./real-git/scan";
import { createTree } from "./tree";

function lint(files: Record<string, string>) {
  const tree = createTree();
  try {
    tree.write("bunfig.toml", readFileSync("bunfig.toml", "utf8"));
    for (const [name, source] of Object.entries(files)) tree.write("skills/spec/tools/" + name, source);
    const result = Bun.spawnSync([process.execPath, "lint", "--format=unix", "--quiet"], { cwd: tree.root });
    return { status: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
  } finally { tree.cleanup(); }
}

test("configured lint rejects an indirect cycle but permits an erased return edge", () => {
  const chain = { "a.ts": 'import { b } from "./b"; export type A = string; export const a = () => b();', "b.ts": 'import { c } from "./c"; export const b = () => c();' };
  const cycle = lint({ ...chain, "c.ts": 'import { a } from "./a"; export const c = () => a();' });
  expect(cycle.output).toContain("import/no-cycle");
  expect(cycle.status).toBe(1);
  const types = lint({ ...chain, "c.ts": 'import type { A } from "./a"; export const c = (): A => "ok";' });
  expect(types.status, types.output).toBe(0);
});

test("runtime traversal catches side-effect cycles even without named imports", () => {
  const tree = createTree();
  try {
    const a = tree.write("a.ts", 'import "./b";');
    tree.write("b.ts", 'import "./c";');
    tree.write("c.ts", 'import type { A } from "./a";');
    expect(importScanner(tree.root).reaches(a, [a])).toBeFalse();
    tree.write("c.ts", 'import "./a";');
    expect(importScanner(tree.root).reaches(a, [a])).toBeTrue();
  } finally { tree.cleanup(); }
});

const modules = {
  "plan/revision/decision.ts": "export const decide = 1;",
  "plan/revision/preview.ts": "export const preview = 1;",
  "plan/read-plans.ts": "export const readLocalPlans = 1, readPlansAt = 2;",
  "pr/actions/pr-text.ts": "export const body = 1;",
  "crew/actions/start-session.ts": "export const start = 1;",
  "crew/actions/tick.ts": "export const tick = 1;",
  "launch/open-chat.ts": "export const start = 1;",
  "plan/send-first.ts": "export const sendFirst = async () => undefined;",
  "plan/ops/task.ts": "export const edit = 1;",
  "runtime/worker-host.ts": "export type WorkerHost = string;",
};

test.each([
  ["pr/actions/open.ts", 'export { readPlansAt as look } from "../../plan/read-plans";', "state selection"],
  ["commands/crew/cloud-ports.ts", 'gitAt(root, runner).out(["ls-remote"]);', "Git"],
  ["pr/actions/open.ts", 'git.run(["rev-parse", "HEAD"]);', "Git"],
  ["plan/revision/save.ts", 'runner.run(["git", "push"]);', "Git"],
  ["plan/revision/decision.ts", 'hub.db.query("SELECT *");', "SQL"],
  ["crew/actions/message.ts", 'hub.db.prepare("SELECT *");', "SQL"],
  ["plan/revision/save.ts", 'await Bun.sleep(20);', "retry"],
  ["commands/crew/cloud-ports.ts", 'setTimeout(again, 1);', "retry"],
  ["commands/pr.ts", 'export { body } from "../pr/actions/pr-text";', "public PR"],
  ["commands/crew.ts", 'export { start } from "../crew/actions/start-session";', "public crew"],
  ["commands/plan.ts", 'export { decide } from "../plan/revision/decision";', "public revision"],
  ["pr/actions/open.ts", 'export { tick } from "../../crew/actions/tick";', "another workflow"],
  ["crew/rules/work.ts", 'export { edit } from "../../plan/ops/task";', "pure rule"],
  ["commands/crew/preview-crew.ts", 'export { start } from "../../launch/open-chat";', "preview"],
  ["crew/actions/run.ts", 'import { readLocalPlans as local } from "../../plan/read-plans"; local();', "checkout"],
  ["crew/rules/work.ts", 'import { readFile as load } from "node:fs"; load();', "adapter"],
  ["crew/rules/work.ts", 'export const result = Bun.spawn(["git"]);', "capability"],
  ["plan/revision/save.ts", 'import { sendFirst as drain } from "../send-first"; drain(git, deps);', "sender wait"],
  ["crew/rules/work.ts", 'export const now = Date.now();', "clock"],
  ["plan/ops/add.ts", 'import { readPlansAt } from "../read-plans"; readPlansAt();', "state selection"],
  ["plan/ops/tick.ts", 'export const result = db.query("SELECT *");', "SQL"],
  ["plan/ops/tick.ts", 'export const result = git.out(["status"]);', "Git"],
  ["plan/revision/decision.ts", 'export const result = summary.startsWith("Done");', "rendered"],
  ["plan/revision/decision.ts", 'if (result.summary.includes("Done")) accept();', "rendered"],
  ["plan/revision/save.ts", 'export const key = JSON.stringify(preview);', "identity"],
  ["crew/actions/run.ts", 'setTimeout(retry, 10);', "retry"],
])("%s rejects %s", (file, source, reason) => {
  const bad = lint({ ...modules, [file]: source });
  expect(bad.output).toContain(reason);
  expect(bad.status).toBe(1);
});

test("public entry points, supplied facts, adapter operations and checkout diagnostics remain legal", () => {
  const good = lint({
    ...modules,
    "commands/crew.ts": 'export { tick } from "../crew/actions/tick";',
    "commands/pr.ts": 'export { open } from "../pr/actions/open";',
    "pr/actions/open.ts": "export const open = 1;",
    "commands/plan.ts": 'export { preview } from "../plan/revision/preview";',
    "crew/rules/work.ts": 'import type { WorkerHost } from "../../runtime/worker-host"; export type Host = WorkerHost; export const match = /task/.exec(name);',
    "plan/ops/note-baseline.ts": "export type BasedOn = string;",
    "crew/rules/cloud-run.ts": 'import type { BasedOn } from "../../plan/ops/note-baseline"; export type Base = BasedOn;',
    "crew/prepare-worker.ts": 'export { readPlansAt } from "../../plan/read-plans";',
    "commands/record-export.ts": 'import { sendFirst as flush } from "../plan/send-first"; await flush(git, deps, aboutSpec(spec));',
    "doctor/check.ts": 'export { readLocalPlans } from "../plan/read-plans";',
    "plan/ops/tick.ts": 'export const day = new Date(given);',
    "hub/read.ts": 'export const rows = db.query("SELECT *");',
    "core/git.ts": 'export const run = Bun.spawn(["git"]);',
    "plan/revision/save.ts": 'export const key = JSON.stringify(preview.outputs);',
    "plan/revision/decision.ts": 'export const accepted = outcome.kind === "landed";',
  });
  expect(good.status, good.output).toBe(0);
});

test("normal lint checks publication outcomes and promises without editor hooks", () => {
  const api = [
    'type State = "published" | "held";',
    'declare function publish(): Promise<State>;',
    'declare function supervise(task: () => void): void;',
    'declare const state: State;',
  ].join("\n");
  const file = "plan/revision/save.ts";
  const bad = lint({ [file]: api + `
    switch (state) { case "held": break; default: break; }
    publish();
    supervise(async () => { await publish(); });
  ` });
  for (const diagnostic of ["switch-exhaustiveness-check", "no-floating-promises", "no-misused-promises"])
    expect(bad.output).toContain(diagnostic);
  expect(bad.status).toBe(1);
  const good = lint({ [file]: api + `
    switch (state) { case "held": break; case "published": break; }
    supervise(() => { void publish().catch(report); });
    declare function report(error: unknown): void;
  ` });
  expect(good.status, good.output).toBe(0);
});
