import { expect, test } from "bun:test";
import { lintConfig, type Exceptions } from "./lint-config";
import { importScanner } from "./real-git/scan";
import { createTree } from "./tree";

function lint(files: Record<string, string>, counts?: Exceptions["counts"]) {
  const tree = createTree();
  try {
    lintConfig(tree, counts);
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

const REJECTED: [file: string, source: string, reason: string][] = [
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
];

test("each boundary rejects what crosses it", () => {
  // One run takes every case whose file no other case in it has.
  const runs: (typeof REJECTED)[] = [];
  for (const rejected of REJECTED) {
    const run = runs.find((cases) => !cases.some(([file]) => file === rejected[0]));
    if (run) run.push(rejected);
    else runs.push([rejected]);
  }
  for (const cases of runs) {
    const { status, output } = lint({ ...modules, ...Object.fromEntries(cases) });
    expect(status).toBe(1);
    for (const [file, source, reason] of cases) {
      const errors = output.split("\n").filter((line) => line.includes(`/tools/${file}:`) && line.includes("[Error/"));
      expect(errors.join("\n"), `${file}: ${source}`).toContain(reason);
    }
  }
}, 20_000);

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
    "core/run.ts": 'export const run = Bun.spawn(["git"]);',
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

const WAY_OUT = /^(.+?):\d+:\d+: (.*) \[Error\/spec-driven\/one-way-out\]$/gm;
const waysOut = (output: string) => [...output.matchAll(WAY_OUT)].map(([, file, message]) => ({ file: file!.split("/tools/")[1], message: message! }));

const WAITS = {
  "a push on any variable": 'export const look = (g: Git) => g.run(["push"]);',
  "a fetch behind Git's own options": 'export const look = (g: Git) => g.out(["-c", "a=b", "--no-replace-objects", "fetch", "origin"]);',
  "a list that starts with git": 'export const look = (r: Runner) => r.run(["git", "ls-remote", "origin"]);',
  "a list that is handed on": 'export function* look() { yield ["ls-remote", "origin"]; }',
  "an update of all remotes": 'export const look = (g: Git) => g.run(["remote", "update"]);',
  "GitHub's program": 'export const look = (r: Runner, args: string[]) => r.run(["gh", ...args]);',
  "the remote port outside the adapters": 'export const look = (g: Git) => remoteGit(g).listRefs(["refs/heads/main"], NETWORK);',
  "any words on purpose": 'export const look = (g: Git, words: string[]) => networkGit(g).run(words, NETWORK);',
  "a question that is written out there": 'export const look = (g: Git) => networkGit(g).run(["ls-remote", "origin"], NETWORK);',
  "words that nobody can see": 'export const look = (r: AsyncRunner, args: string[]) => r.run(["git", ...args]);',
  "a helper that fetches": 'export const look = (g: Git) => pinDefault(g, "main");',
  "a helper that pushes": 'export const look = (g: Git) => leasePush(g, ref, "", spec);',
  "a request": 'export const look = () => fetch("https://api.github.com");',
  "a plan read that waits": 'export const look = (dir: string) => readPlansNow(dir, deps, now);',
  "a port that asks origin": 'export const look = (git: Git) => recordPortsOf(git, {})?.port.fetchTip();',
  "a push that a comment allows": '// eslint-disable-next-line spec-driven/one-way-out\nexport const look = (g: Git) => g.run(["push"]);',
  "a read from origin": 'export const look = (git: Git) => loadMainline(git, "main", { from: "origin" });',
};
const STARTS = {
  "Bun.spawn": 'export const child = Bun.spawn(["bun", "x.ts"]);',
  "a shell line": "export const child = Bun.$`ls`;",
  "Node's own": 'import { spawn } from "node:child_process"; export const child = spawn("ls");',
  "a program through a runner": 'export const look = (r: Runner) => r.run(["ps", "-ax"]);',
  "an unknown word": 'export const look = (g: Git) => g.run(["submodule", "update"]);',
};

test("a new file can't wait for GitHub or start a program, however it is written", () => {
  const cases = [...Object.entries(WAITS), ...Object.entries(STARTS)];
  const { status, output } = lint(Object.fromEntries(cases.map(([, source], i) => [`board/look${i}.ts`, source])));
  const found = Map.groupBy(waysOut(output), ({ file }) => file);
  cases.forEach(([name], i) => {
    const [finding, ...more] = found.get(`board/look${i}.ts`) ?? [];
    expect(more, name).toEqual([]);
    // The hub comes first, the list last. A program needs other advice.
    if (Object.hasOwn(WAITS, name)) expect(finding?.message, name).toMatch(/readPlansAt.*recordPortsOf.*RemoteGit.*exceptions\.json/);
    else expect(finding?.message, name).toMatch(/starts a program.*gitAt.*exceptions\.json/);
  });
  expect(status, output).toBe(1);
});

test("the approved path, the adapters and look-alikes stay free", () => {
  const push = 'export const send = (g: Git) => g.run(["push", "origin"]);';
  const { status, output } = lint({
    "sync/send.ts": push, "publish/push.ts": push, "runtime/claude/stop.ts": 'export const stop = (r: Runner) => r.run(["claude", "stop"]);',
    "board/look.ts": [
      'export const look = (g: Git) => [g.run(["remote", "get-url", "origin"]), g.run(["--no-optional-locks", "status"]), g.run(["-C", dir, ...UNCOMMITTED])];',
      'export const words = ["push"], hosts = ["claude", "codex"].includes(name), shown = Bun.$.escape(name);',
      'export const rows = db.query("SELECT 1").run(["pending", id]);',
      'export const plans = readPlansAt(dir, deps, now), base = loadMainline(git, "main", { from: "hub" });',
      'export const take = (fetch: (id: string) => void) => fetch("1");',
    ].join("\n"),
  });
  expect(status, output).toBe(0);
});

test("a listed file keeps exactly its number, and the message says which to set", () => {
  const pushes = (n: number) => Array.from({ length: n }, (_, i) => `export const send${i} = (g: Git) => g.run(["push", "origin"]);`).join("\n");
  const listed = { remote: 2, kind: "push", why: "it is a test" };
  const { output } = lint({ "board/same.ts": pushes(2), "board/more.ts": pushes(3), "board/fewer.ts": pushes(1), "board/none.ts": "export const none = 1;" },
    { "board/same.ts": listed, "board/more.ts": listed, "board/fewer.ts": listed, "board/none.ts": listed });
  const said = Object.fromEntries(waysOut(output).map(({ file, message }) => [file, message]));
  expect(Object.keys(said).sort()).toEqual(["board/fewer.ts", "board/more.ts", "board/none.ts"]);
  expect(said["board/more.ts"]).toContain("3 here, 2 listed");
  expect(said["board/fewer.ts"]).toContain("Set remote to 1");
  expect(said["board/none.ts"]).toContain("Take remote off");
});
