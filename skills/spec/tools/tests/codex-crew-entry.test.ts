import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Worker } from "../crew/rules/crews";
import { inspectCandidate } from "../runtime/codex/candidate";
import { crewRequest } from "../runtime/codex/crew-request";
import { claimsOn, isAssigned, leftRow, rowFor, saveShutdown } from "../runtime/codex/crew-row";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { LOCAL_CODEX } from "../runtime/sessions";
import { helperFixture } from "./crew-native-fixture";
import { crewsInMemory } from "./simulator/crews-in-memory";
import { gitAt } from "../core/git";
import { createTree } from "./tree";

test("ordinary crew refuses a non-checkout before native discovery or registration", () => {
  const tree = createTree("crew-entry-");
  try {
    const cwd = join(tree.root, "project");
    mkdirSync(cwd);
    const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../..")));
    if (!assets.ok) throw Error(assets.reason);
    const { root, revision } = assets.value;
    const tools = join(root, "skills/spec/tools");
    for (const [name, request] of [
      ["spec", "oversee-crew alpha"], ["spec-oversee-crew", "alpha"], ["spec", "execute alpha 1"],
    ] as const) {
      const skill = join(root, "skills", name, "SKILL.md");
      const child = Bun.spawnSync([process.execPath, "--preload", join(tools, "tests/writer-readiness-preload.ts"),
        join(tools, "codex.ts"), "--skill", skill, "--request", request, "--revision", revision], {
        cwd, env: { PATH: tree.root, HOME: tree.root, CODEX_THREAD_ID: "controller" },
      });
      expect(child.exitCode).toBe(1);
      expect(child.stderr.toString()).toBe('writer-readiness {"sync":[],"async":[],"spawns":0}\n');
      expect(child.stdout.toString()).toContain("requires a Git checkout root");
      expect(readdirSync(cwd)).toEqual([]);
    }
  } finally { tree.cleanup(); }
}, 30_000);

const PACKAGE = "sha256:" + "a".repeat(64), THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824", CWD = "/trees/alpha-pr-a";
const own = { source: LOCAL_CODEX, id: THREAD };
const sent = (more: Partial<Worker> = {}): Worker => ({ id: "w1", project: "crm", run: "r1", host: "codex", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 0, state: "started", slot: 1,
  cwd: CWD, branch: "feat/alpha-pr-a", launch: { head: "abc", revision: PACKAGE }, thread: THREAD, session: "codex-" + THREAD, ...more });

test("a Codex worker gets its row only for what it was sent for, in its folder, on its branch and with its plugin", () => {
  const asks = (request: string, row: Worker, at: { branch?: string; head?: string; cwd?: string } = {}, handoff = false) => {
    const { branch = "feat/alpha-pr-a", head = "abc", cwd = CWD } = at;
    // No commit it doesn't start from is known here.
    const git = gitAt(cwd, { run: () => ({ code: 1, stdout: "", stderr: "" }) });
    return rowFor(crewRequest(ordinaryRequest(["spec", request, PACKAGE, "--", "claim", "list"], "/plugin")), [row], { own, cwd, git, tree: { branch, head } }, handoff)?.id;
  };
  expect(asks("execute alpha 1", sent())).toBe("w1");
  const sitter = sent({ kind: "babysit", target: "B", launch: { head: "abc", revision: "older", hold: true } });
  expect(asks("babysit alpha B hold", sitter)).toBe("w1");
  const older = sent({ launch: { head: "abc", revision: "older" } });
  expect(asks("execute alpha 1", older, {}, true)).toBe("w1");
  for (const refused of [
    asks("execute alpha 2", sent()), asks("babysit alpha B", sitter), asks("execute alpha 1", older),
    asks("execute alpha 1", sent(), { branch: "feat/other" }), asks("execute alpha 1", sent(), { head: "def" }), asks("execute alpha 1", sent(), { cwd: "/elsewhere" }),
    asks("execute alpha 1", sent({ state: "ended" })), asks("execute alpha 1", sent({ thread: "another", session: "codex-another" })), asks("execute alpha 1", sent({ run: undefined })),
  ]) expect(refused).toBeUndefined();
});

test("a folder a crew sent somebody to is that worker's alone, and one that was given up is found again", () => {
  const other = { ...own, id: "another" };
  expect([isAssigned([sent()], own, "/elsewhere"), isAssigned([sent()], other, CWD), isAssigned([sent()], other, "/elsewhere")]).toEqual([true, true, false]);
  const left = sent({ state: "ended" });
  expect([leftRow([left], own, CWD)?.id, leftRow([left], other, CWD), leftRow([left, sent({ id: "w2", thread: "another", session: "codex-another" })], own, CWD)]).toEqual(["w1", undefined, undefined]);
});

test("a claim counts as held only by its own session in its own folder", () => {
  const row = { ...sent(), cwd: CWD };
  const on = (claim?: { session?: string; cwd?: string; phase?: string }) => {
    const claims = claim ? [{ project: "crm", spec: "alpha", phase: "1", session: "codex-" + THREAD, cwd: CWD, takenAt: "now", person: "anton", machine: "mac", ...claim }] : [];
    const store = crewsInMemory({ runs: [], workers: [row] }, () => claims);
    return claimsOn({ store, project: "crm" }, row);
  };
  expect(on({})).toEqual({ isHeld: true, isFree: false });
  expect(on()).toEqual({ isHeld: false, isFree: true });
  for (const theirs of [{ session: "codex-another" }, { cwd: "/elsewhere" }, { phase: "2" }]) expect(on(theirs)).toEqual({ isHeld: false, isFree: false });
});

test("the hand-off of a Codex worker keeps what its helpers looked like, and nothing while one of them can't be seen", async () => {
  const row = { ...sent({ thread: "worker", session: "codex-worker" }), cwd: "/lane" };
  const store = crewsInMemory({ runs: [], workers: [row] }, () => []);
  const f = helperFixture("/lane");
  const save = () => saveShutdown({ store }, { source: LOCAL_CODEX, id: "worker" }, row, { id: "original" },
    { close() {}, request: async (method, params) => f.read(method, params) ?? { ok: false, reason: "unexpected request" } });
  await save();
  expect(store.read().workers).toEqual([row]);
  f.unloaded.status.type = "idle";
  await save();
  expect(store.read().workers).toEqual([{ ...row, shutdown: expect.any(String) }]);
});
