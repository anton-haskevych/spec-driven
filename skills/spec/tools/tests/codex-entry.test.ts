import { afterEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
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
  const silent = as({ ok: false, reason: "no daemon" });
  await expect(silent("pr", "merge", "7")).rejects.toThrow("no daemon");
  expect(await silent("phase", "tick", "alpha", "1", "1.1")).toBe("ran");
  expect(ran).toEqual(["context", "phase"]);
});

test("nobody and somebody unclear can't even look", async () => {
  for (const env of [{}, { CLAUDE_CODE_SESSION_ID: "s" }, { CODEX_THREAD_ID: THREAD, CLAUDE_CODE_SESSION_ID: "s" }, { CODEX_THREAD_ID: THREAD, CODEX_HOME: "/elsewhere" }])
    await expect(runCodexCommand(["settings"], "/work", crewDepsOn(stubRunner([]), { env }), async () => { throw Error("dispatched"); })).rejects.toThrow(/Codex/);
});

test("a session of another package stops, and one that names no revision goes on", async () => {
  const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD }, plugin });
  const type = (...argv: string[]) => runCodexCommand(argv, "/work", deps, async () => "ran");
  await expect(type("spec", "status alpha", "sha256:" + "b".repeat(64), "--", "settings")).rejects.toThrow("another package");
  expect(await type("spec", "status alpha", REVISION, "--", "settings")).toBe("ran");
  expect(await type("spec", "status alpha", "--", "settings")).toBe("ran");
});

test("a babysitter that was told to hold can't merge, whatever its command says", async () => {
  const f = await crewWith({ state: "ended" });
  process.env.SPEC_HUB = f.hub.root;
  const gh = stubRunner([[["gh", "pr", "view"], { stdout: ghPrViewJson({ number: 7, headRefName: "feat/alpha-pr-a" }) }]]);
  const deps: CrewDeps = { ...f.deps, plugin, env: { CODEX_THREAD_ID: "a-person" }, runner: routeGh(gh, f.deps.runner) };
  const merge = (request: string) => runCodexCommand(["spec", request, "--", "pr", "merge", "7"], f.root, deps, (...given) => runForSession(given[0], given[1], given[2], { ...given[3], tell: () => {} }));
  expect(await merge("babysit alpha A hold")).toContain("started with hold");
  expect(await merge("babysit alpha A")).not.toContain("started with hold");
});

test("switching to review validates project roles even after prep supplied delegates", async () => {
  const tree = createTree();
  try {
    const project = realpathSync(tree.root);
    const runner = stubRunner([[["git", "rev-parse", "--show-toplevel"], { stdout: project }]]);
    const deps = crewDepsOn(runner, { env: { CODEX_THREAD_ID: THREAD } });
    const enter = (request: string) => runCodexCommand(["spec", request], project, deps, async ([command, ...args]) => {
      expect(command).toBe("context");
      return contextPack(project, parseContextRequest(args), contextDeps({ runner }));
    });
    const role = ".codex/agents/principal-engineer.toml";
    tree.write(".claude/taxonomy.md", "Project vocabulary");
    tree.spec("alpha", { "product-brief.md": "Offer checkout" });
    tree.write(role, 'developer_instructions = "Read the plan."');
    expect(await enter("alpha")).toContain("Routing");
    expect(await enter("prep alpha")).toContain(join(project, role));
    tree.spec("alpha", { "progress.md": "# Checkout", "ledger/INDEX.md": "# Ledger" });
    expect(await enter("alpha")).toContain('mode="resume"');
    expect(await enter("execute")).toContain("take its top row");
    const review = await enter("review alpha");
    expect(review).toContain(join(project, role));
    expect(review).toContain("Project vocabulary");
    tree.write(role, "invalid toml");
    expect(await enter("prep alpha")).toContain("Cannot verify principal-engineer");
    await expect(enter("review alpha")).rejects.toThrow("Cannot verify principal-engineer");
  } finally { tree.cleanup(); }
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
    const answers = async (skill: string, request: string, said = "") => runCodexCommand([skill, request], tree.root, deps, async (command) => { asked.push(command.join(" ")); return said; });
    const asked: string[] = [];
    expect(await answers("spec-execute", "alpha 1", "<pack>")).toBe(`Workflow: execute. Follow ${root}/skills/spec/execute.md.\n\n<pack>`);
    expect(await answers("spec", "oversee alpha", "crew")).toContain("oversee-crew.md");
    expect(await answers("spec-list", "")).toContain("list.md");
    const review = await answers("spec", "alpha REVIEW!");
    for (const part of ["review.md", "## Taxonomy", "principal-engineer"]) expect(review).toContain(part);
    expect(asked).toEqual(["context execute alpha 1", "crew overseer --spec alpha", "context list ", "context alpha REVIEW!"]);
  } finally { tree.cleanup(); }
});
