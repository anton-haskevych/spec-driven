import { afterEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { withInstructions } from "../runtime/codex/entry";
import { valueOf } from "./hub-fixture";
import { contextPack } from "../commands/context";
import { parseContextRequest } from "../context/request";
import { contextDeps } from "./context-fixture";
import { dispatchForSession } from "../commands/crew/arriving-worker";
import type { CrewDeps } from "../crew/deps";
import type { Worker } from "../crew/rules/crews";
import { runForSession } from "../dispatch";
import type { WorkerHost } from "../runtime/worker-host";
import { crewDepsOn, noCodex } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { ghPrViewJson } from "./pr-factories";
import { routeGh, stubRunner } from "./stub-runner";
import { createTree } from "./tree";

// What a Codex session types, through its entry and the dispatcher both apps share.

const THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824", ME = "codex-" + THREAD;
const root = realpathSync(join(import.meta.dir, "../../../.."));
const REVISION = "sha256:" + "a".repeat(64);
const plugin = () => ({ ok: true as const, value: { root, revision: REVISION } });

test("the selected package supplies only its opening paragraphs or a guide pointer", () => {
  const tree = createTree();
  try {
    const options = { root: tree.root, project: tree.root, mode: "handoff" };
    const guide = join(tree.root, "skills/spec/handoff.md");
    const pack = "Long " + "ø".repeat(33000) + "</spec-pack>";
    const answer = () => withInstructions(pack, options);
    const pointer = "Workflow: handoff. Follow " + guide + ".\n\n";
    expect(answer()).toBe(pointer + pack);
    const start = "# Example\n\n## Overview\n\n";
    const decoys = "### Details\n\nExtra\n\n~~~\n## Overview\n~~~\n\n> ## Overview\n> quoted";
    tree.write("skills/spec/handoff.md", start + "One & two.\n\nThen stop.\n\n" + decoys);
    expect(answer() === pointer + "One & two.\n\nThen stop.\n\n" + pack).toBeTrue();
    for (const wrong of ["> Quoted", "~~~\nFake\n~~~", "One\n\nTwo\n\nThree", "[link](elsewhere.md)"]) {
      tree.write("skills/spec/handoff.md", start + wrong + "\n\n" + decoys);
      expect(answer() === pointer + pack).toBeTrue();
    }
  } finally { tree.cleanup(); }
});

let crew: CrewInHub | undefined;
const { SPEC_HUB } = process.env;
afterEach(() => { crew?.cleanup(); crew = undefined; if (SPEC_HUB === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = SPEC_HUB; });

// A crew with one Codex worker, and the entry as that worker's commands reach it.
async function crewWith(row: Partial<Worker>, host: Partial<WorkerHost> = {}) {
  const f = crew = await crewInHub();
  Object.assign(f.deps.hosts.codex, { isHelper: async () => ({ ok: true, value: false }), ...host });
  f.add({ workers: [{ id: "w1", project: f.crews.project, run: f.runs()[0]!.id, host: "codex", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: f.now(), state: "started",
    slot: 1, cwd: f.lane, branch: "feat/alpha-pr-a", launch: { revision: REVISION }, sentAt: f.now(), thread: THREAD, digest: "d", ...row }] });
  const deps: CrewDeps = { ...f.session(ME).deps, plugin };
  const type = (...argv: string[]) => runCodexCommand(argv, f.lane, deps,
    (command, project, given) => dispatchForSession(project, command, async ({ assignment, ended }) => {
      if (command[0] === "session") await ended?.();
      return `ran for ${assignment?.phase ?? "nobody"}`;
    }, given, { folder: f.hub.root, tell: () => {} }));
  return { ...f, deps, type };
}
const BRIEFED = ["--skill", join(root, "skills/spec/SKILL.md"), "--request", "execute alpha 1", "--revision", REVISION, "--"];

test("a worker whose start was lost claims its phase, and its end leaves the proof that it stopped", async () => {
  const f = await crewWith({ state: "uncertain" }, {
    find: async () => ({ kind: "found", worker: { id: ME, sessionId: THREAD, firstTurn: "turn-1" } }), endProof: async () => "proof" });
  expect(await f.type(...BRIEFED, "claim", "take", "alpha", "1")).toBe("ran for 1");
  expect(f.workers()).toMatchObject([{ state: "started", session: ME, turn: "turn-1" }]);
  await f.type("session", "end");
  expect(f.workers()).toMatchObject([{ shutdown: "proof" }]);
});

test("a worker whose launch was closed changes nothing any more", async () => {
  const f = await crewWith({ session: ME, turn: "turn-1" });
  f.close(ME);
  expect(await f.session("next").enter("1")).toBe("in");
  const before = f.workers();
  await expect(f.type(...BRIEFED, "push")).rejects.toThrow("launch on alpha execute 1 was closed");
  expect(f.workers()).toEqual(before);
});

test("a helper only reads, and a merge waits until Codex can say who asks", async () => {
  const ran: string[] = [];
  const as = (answer: Awaited<ReturnType<NonNullable<WorkerHost["isHelper"]>>>) => (...command: string[]) => {
    const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD } });
    deps.hosts = { ...deps.hosts, codex: { ...noCodex, isHelper: async (session) => session === ME ? answer : { ok: true, value: false } } };
    return runCodexCommand(command, "/work", deps, async ([name = ""]) => { ran.push(name); return "ran"; });
  };
  const helper = as({ ok: true, value: true });
  for (const change of [["push"], ["context", "execute", "alpha", "1"], ["phase", "tick", "alpha", "1", "1.1"]]) await expect(helper(...change)).rejects.toThrow("helper");
  expect(await helper("context", "status", "alpha")).toBe("ran");
  const direct = ["crew", "direct", "--spec", "alpha", "plan", "revise", "alpha", "--file", "draft.json"];
  expect(await helper(...direct)).toBe("ran");
  expect(await helper(...direct.slice(0, -1), "--apply")).toBe("ran");
  await expect(helper(...direct, "--apply")).rejects.toThrow("helper");
  const silent = as({ ok: false, reason: "no daemon" });
  await expect(silent("pr", "merge", "7")).rejects.toThrow("no daemon");
  expect(await silent("phase", "tick", "alpha", "1", "1.1")).toBe("ran");
  expect(ran).toEqual(["context", "crew", "crew", "phase"]);
});

test("nobody and somebody unclear can't even look", async () => {
  for (const env of [{}, { CLAUDE_CODE_SESSION_ID: "s" }, { CODEX_THREAD_ID: THREAD, CLAUDE_CODE_SESSION_ID: "s" }, { CODEX_THREAD_ID: THREAD, CODEX_HOME: "/elsewhere" }])
    await expect(runCodexCommand(["settings"], "/work", crewDepsOn(stubRunner([]), { env }), async () => { throw Error("dispatched"); })).rejects.toThrow(/Codex/);
});

test("a session of another package stops, and one that names no revision goes on", async () => {
  const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD }, plugin });
  const type = (...argv: string[]) => runCodexCommand(argv, "/work", deps, async () => "ran");
  await expect(type("spec", "status alpha", "sha256:" + "b".repeat(64), "--", "settings")).rejects.toThrow("another package");
  await expect(type("spec", "status alpha", "sha256:" + "b".repeat(64), "--", "plan", "--help")).rejects.toThrow("another package");
  await expect(type("spec", "execute alpha 1", "sha256:" + "b".repeat(64))).rejects.toThrow("another package");
  expect(await type("spec", "status alpha", REVISION, "--", "settings")).toBe("ran");
  expect(await type("spec", "status alpha", "--", "settings")).toBe("ran");
});

test("a babysitter that was told to hold can't merge, whatever its command says", async () => {
  const f = await crewWith({ state: "ended" });
  process.env.SPEC_HUB = f.hub.root;
  const gh = stubRunner([[["gh", "pr", "view"], { stdout: ghPrViewJson({ number: 7, headRefName: "feat/alpha-pr-a" }) }]]);
  const deps: CrewDeps = { ...f.deps, plugin, env: { CODEX_THREAD_ID: "a-person" }, runner: routeGh(gh, f.deps.runner) };
  const merge = (request: string) => runCodexCommand(["spec", request, "--", "pr", "merge", "7"], f.root, deps, (...given) => runForSession(given[0], given[1], given[2], { ...given[3], tell: () => {} }));
  for (const held of ["babysit alpha B hold", "babysit alpha B HOLD", "babysit alpha hold"]) expect(await merge(held), held).toContain("started with hold");
  expect(gh.calls.filter((argv) => argv[1] !== "pr" || argv[2] !== "view"), "only the PR itself was read").toEqual([]);
  for (const free of ["babysit alpha A", "babysit hold B"]) expect(await merge(free), free).not.toContain("started with hold");
});

test("a sitter's saved hold wins over a request that leaves it out", async () => {
  const f = await crewWith({ kind: "babysit", target: "A", title: "alpha babysit A", slot: undefined, session: ME, turn: "turn-1", launch: { revision: REVISION, hold: true } });
  process.env.SPEC_HUB = f.hub.root;
  const gh = stubRunner([[["gh", "pr", "view"], { stdout: ghPrViewJson({ number: 7, headRefName: "feat/alpha-pr-a" }) }]]);
  const deps: CrewDeps = { ...f.deps, plugin, runner: routeGh(gh, f.deps.runner) };
  f.tree.spec("alpha", { "CLAUDE.md": "# Alpha", "ledger/INDEX.md": "# Ledger", "progress.md": "- [x] Phase 1 — Cart → `phases/phase-1.md`\n", "phases/phase-1.md": "---\npr: A\n---\n- [x] total\n" });
  const type = (...argv: string[]) => runCodexCommand(argv, f.root, deps, (...given) => runForSession(given[0], given[1], given[2], { ...given[3], tell: () => {} }));
  const pack = await type("spec", "babysit alpha A");
  expect(pack).toContain("Mode: hold-for-review");
  expect(pack).toContain("## 3b. Hold for review");
  expect(await type("spec", "babysit alpha A", "--", "pr", "merge", "7")).toContain("started with hold");
});

test("switching to review validates project roles even after prep supplied delegates", async () => {
  const tree = createTree();
  try {
    const project = realpathSync(tree.root);
    const runner = stubRunner([[["git", "rev-parse", "--show-toplevel"], { stdout: project }],
      [["git", "rev-parse"], { code: 128, stderr: "not a git repository" }]]);
    const deps = crewDepsOn(runner, { env: { CODEX_THREAD_ID: THREAD } });
    const enter = (request: string) => runCodexCommand(["spec", request], project, deps, async ([command, ...args], _, _deps, options) => {
      expect(command).toBe("context");
      return contextPack(project, parseContextRequest(args), contextDeps({ runner, onWorkflow: options?.onWorkflow }));
    });
    const role = ".codex/agents/principal-engineer.toml";
    tree.write(".claude/taxonomy.md", "Project vocabulary".repeat(2000));
    tree.spec("alpha", { "product-brief.md": "Offer checkout" });
    tree.write(role, 'developer_instructions = "Read the plan."');
    expect(await enter("alpha")).toContain("Routing");
    expect(await enter("prep alpha")).toContain(join(project, role));
    tree.spec("alpha", { "progress.md": "# Checkout", "ledger/INDEX.md": "# Ledger" });
    const provisional = await enter("alpha");
    expect(provisional).toContain('mode="resume"');
    expect(provisional).toContain("Routing");
    expect(provisional).not.toContain("Show Stage A");
    const unresolved = await enter("execute");
    expect(unresolved).toContain("take its top row");
    expect(unresolved).not.toContain("Verify the target and authority");
    const opening = readFileSync(join(root, "skills/spec/review.md"), "utf8").split("## Overview")[1]!.split("\n## ")[0]!.trim();
    for (const review of [await enter("review alpha"), await runCodexCommand(["spec-review", "alpha"], project, deps)]) {
      expect(review).toContain(join(project, role));
      expect(review).toContain("Project vocabulary");
      expect(review.split(opening)).toHaveLength(2);
      expect(review).toContain("whole-spec council");
      expect(review.indexOf("whole-spec council")).toBeLessThan(review.indexOf("five independent specialists"));
      expect(review.indexOf(opening)).toBeLessThan(review.indexOf("## Taxonomy"));
      expect(review).toContain("capacity limits");
    }
    expect(await runCodexCommand(["context", "review", "alpha"], project, deps)).toBe("");
    tree.write(role, "invalid toml");
    expect(await enter("prep coupons")).toContain("Cannot verify principal-engineer");
    await expect(enter("review alpha")).rejects.toThrow("Cannot verify principal-engineer");
  } finally { tree.cleanup(); }
});

test("a paused successor gets one live briefing and a late arrival gets only the refusal", async () => {
  const f = crew = await crewInHub();
  process.env.SPEC_HUB = f.hub.root;
  f.change({ state: "paused" });
  const run = f.runs()[0]!;
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, rotations: [{
    id: "move", run: run.id, byOverseer: run.overseer!, n: 2, title: "alpha oversee-crew 2", stage: "started",
    sender: "p1", session: ME, madeAt: f.now(),
  }] } })));
  const deps = f.session(ME, f.root).deps;
  const asked: string[] = [];
  const enter = () => runCodexCommand(["spec", "oversee alpha"], f.root, deps, (...args) => {
    asked.push(args[0].join(" "));
    return runForSession(...args);
  });
  const first = await enter();
  expect(first).toContain("read the live crew briefing first");
  expect(first).toContain("Crew on alpha · paused");
  expect(first).toContain("started this chat");
  expect(asked).toEqual(["crew overseer --spec alpha"]);
  f.change({ overseer: "replacement" });
  const late = await enter();
  expect(late).toContain("came too late");
  expect(late).toBe(await runForSession(["crew", "overseer", "--spec", "alpha"], f.root, deps));
});

test("a bare request answers like Claude's skill, with the instructions Claude has loaded", async () => {
  const tree = createTree();
  try {
    tree.spec("alpha", { "progress.md": "- [ ] Phase 1 — Cart → `phases/phase-1.md`\n" });
    tree.write("docs/specs/alpha/ledger/INDEX.md", "# Ledger\n");
    const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD } });
    const type = (...argv: string[]) => runCodexCommand(argv, tree.root, deps);
    const status = await type("spec-status", "alpha --local");
    expect(status).toBe(await runForSession(["context", "status alpha --local"], tree.root, deps));
    expect(status).toContain("Cart");
    const local = await type("spec-list", "--local");
    expect(local).toBe(await runForSession(["context", "list", "--local"], tree.root, deps));
    const answers = (skill: string, request: string) => runCodexCommand([skill, request], tree.root, deps, async (command, project, _, options) => {
      asked.push(command.join(" "));
      const pack = await contextPack(project, parseContextRequest(command.slice(1)), contextDeps({ onWorkflow: options?.onWorkflow }));
      return "source warning\n" + pack;
    });
    const asked: string[] = [];
    expect(await answers("spec-execute", "alpha 99")).toContain("Stop: no Phase 99");
    expect(await answers("spec-list", "")).toMatch(/list\.md[\s\S]+Show the requested board[\s\S]+source warning/);
    const review = await answers("spec", "alpha REVIEW!");
    for (const part of ["review.md", "## Taxonomy", "principal-engineer"]) expect(review).toContain(part);
    expect(asked).toEqual(["context execute alpha 99", "context list ", "context alpha REVIEW!"]);
  } finally { tree.cleanup(); }
});

test("help keeps Codex identity checks and needs no worker service", async () => {
  const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD } });
  Object.defineProperty(deps, "hosts", { get() { throw Error("opened worker services"); } });
  expect(await runCodexCommand(["crew", "launch", "--help"], root, deps)).toStartWith("usage: bun spec.ts crew");
  await expect(runCodexCommand(["--help"], root, crewDepsOn(stubRunner([]), { env: {} }))).rejects.toThrow("Codex");
});

test("ordinary Codex help reaches usage without initializing execution dependencies", async () => {
  const names = ["CODEX_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "CODEX_HOME"];
  const saved = names.map(name => [name, process.env[name]] as const);
  try {
    for (const name of names) delete process.env[name];
    process.env.CODEX_THREAD_ID = THREAD;
    const answer = await runCodexCommand(["plan", "--help"], root, undefined, async (args, dir, deps) => {
      expect(deps === undefined).toBeTrue();
      return runForSession(args, dir, deps);
    });
    expect(answer).toStartWith("usage: bun spec.ts plan");
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
