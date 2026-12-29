import { afterEach, expect, test } from "bun:test";
import { crewBoard } from "../commands/crew/crew-board";
import { crewLauncher } from "../commands/crew/crew-launcher";
import { previewCrew } from "../commands/crew/preview-crew";
import { changeCrew, startOrTakeOver } from "../commands/crew/start-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import { tick } from "../crew/actions/tick";
import { startsAtOnce } from "../crew/rules/crews";
import { factsOf } from "../crew/crew-facts";
import { factsHere } from "../crew/last-look";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import type { CloudNative } from "../runtime/worker-host";
import { boardInputs, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { FIX } from "./lane-world";

let fixture: CrewInHub | undefined;
afterEach(() => { fixture?.cleanup(); fixture = undefined; });

async function refills(count: number) {
  const f = fixture = await crewInHub({ spec: "alpha", workers: 0 });
  const { deps, crews, root } = f;
  f.tree.write(SETTINGS_FILE, "---\ncloud:\n  ready: setup.sh\n---\n");
  f.tree.write("setup.sh", "bun install\n");
  deps.env = { ...deps.env, CODEX_HOME: root };
  deps.claudeHome = f.lane;
  const run = f.runs()[0]!.id;
  const start = (...args: string[]) => startOrTakeOver(root, ["--spec", "alpha", ...args], crews, deps);
  const calls: string[] = [], usage: string[] = [];
  const controls = { beforeIssue: async () => {}, refused: false, lost: false };
  const native = (name: CloudNative["name"], home: string): CloudNative => ({
    ...deps.hosts[name], name, usage: { label: name, line: () => name,
      read: folder => { usage.push(name + folder); return undefined; },
      refresh: async (_, folder) => { usage.push(name + folder); } },
    async start({ title, cwd }, gate) {
      await controls.beforeIssue();
      const refused = await gate({ title, cwd }, () => calls.push(name + home));
      if (refused || controls.refused) return { kind: "not-started", reason: refused ?? "provider refused" };
      return controls.lost ? { kind: "uncertain", reason: "lost receipt" } : { kind: "started", worker: { id: "session_test" } };
    },
  });
  const claude = native("claude-cloud", deps.claudeHome), codex = native("codex-cloud", "unbound");
  deps.cloudAt = home => native("claude-cloud", home);
  deps.hosts = { ...deps.hosts, "claude-cloud": claude, "codex-cloud": { ...codex, forHome: home => native("codex-cloud", home) } };
  const board = lanesOf(f, count);
  const pass = async (background = false) => {
    const current = f.runs()[0]!, by = current.overseer!;
    const boards = { world: async () => ({ ok: true as const, value: selectionWorld(board(), deps.now()) }), observe: async () => ({ ok: true as const, value: board() }) };
    const picker = crewBoard({ root, crews, deps, boards, run, by, background, noLaunch: false }, { done: [], forYou: [] });
    const workers = crewLauncher(crews, root, deps, picker.starting);
    workers.place = async w => ({ ok: true, value: { cwd: root + "/" + w.target } });
    workers.request = async w => ({ ok: true, value: { title: w.title, cwd: w.cwd!, prompt: "assigned" } });
    return tick({ by, store: crews.store, workers, carry: async () => {}, settle: async () => {},
      atOnce: startsAtOnce(current), newId: () => crypto.randomUUID(),
      choose: rows => picker.choose(rows, { seen: workers.seen, wordsOf: async () => undefined }) }, run);
  };
  return { ...f, calls, usage, start, controls, dispatch: pass,
    look: () => factsHere(factsOf(crews, run), new Set()).get("crew"),
    preview: () => previewCrew(root, "alpha", crews, deps, { board: board() }) };
}

function lanesOf(f: CrewInHub, count: number) {
  const specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
  const ids = Array.from({ length: count + 1 }, (_, i) => String(i + 1));
  return () => {
    const lanes = ids.map(id => ({ id, pr: "L" + id, needs: id === ids.at(-1) ? ["1"] : [] }));
    const phases = lanes.map(({ id, pr, needs }) => phaseState({ id, done: f.state.done.includes(id), edges: phaseEdges({ pr, needs, declared: true }) }));
    const spec = specFixture("alpha", { phases, reviewed: true });
    spec.node.specBranch = specBranch;
    const docs = joinedDocs("alpha", lanes.map(lane => phaseDoc({ ...lane, tasks: [task({ id: lane.id + ".1",
      ...(f.state.done.includes(lane.id) && { done: true, evidence: FIX + " on origin/feat/alpha" }) })] })), { specBranch });
    return boardInputs([spec], { sessions: f.deps.liveSessions(), plans: planSourceOf({ kind: "read", live: true, view: viewOf(docs) }) });
  };
}

test("uncapped refills drain twenty independent lanes and pick up newly unlocked work", async () => {
  const f = await refills(20);
  await f.start("--cloud", "--cloud-provider", "codex");
  const { tried } = await f.dispatch();
  expect(f.calls, JSON.stringify(tried.slice(0, 1))).toEqual(Array(20).fill("codex-cloud" + f.root));
  expect(new Set(f.workers().map(w => w.target)).size).toBe(20);
  f.state.done.push("1");
  f.git.merged = true;
  f.close(f.workers().find(w => w.target === "1")!.session!);
  await f.dispatch(true);
  expect(f.calls).toHaveLength(21);
  expect(f.workers().at(-1)?.target).toBe("21");
  expect(new Set(f.usage)).toEqual(new Set(["codex-cloud" + f.root]));
});

for (const provider of ["codex", "claude"]) test("a replacement overseer keeps the original " + provider + " profile", async () => {
  const f = await refills(3), { deps, crews, root } = f;
  if (provider === "claude") {
    f.change({ overseer: "codex-first" });
    deps.env = { CODEX_THREAD_ID: "first" };
  }
  await f.start("--cloud-workers", "2", "--cloud-provider", provider);
  await f.dispatch();
  const binding = provider + "-cloud" + (provider === "codex" ? root : f.lane);
  expect(f.calls).toEqual([binding, binding]);
  expect(changeCrew("handoff", ["--spec", "alpha"], crews, deps)).toContain("paused");
  deps.env = { CODEX_THREAD_ID: "next", CODEX_HOME: f.lane };
  deps.claudeHome = root;
  expect(await f.start()).toContain("paused");
  f.close(f.workers()[0]!.session!);
  f.state.done.push("1");
  expect(changeCrew("resume", ["--spec", "alpha"], crews, deps)).toContain("running");
  await f.dispatch(true);
  expect(f.calls).toEqual([binding, binding, binding]);
  expect(new Set(f.usage)).toEqual(new Set([binding]));
});

test("an equal-cap switch before issue immediately reselects, an issued lost receipt keeps its place", async () => {
  const f = await refills(1);
  await f.start("--cloud-workers", "1");
  f.change({ workers: 1 });
  const before = f.look();
  f.controls.beforeIssue = async () => {
    f.controls.beforeIssue = async () => {};
    await f.start("--cloud-workers", "1", "--cloud-provider", "codex", "--workers", "1");
  };
  await f.dispatch();
  expect(f.calls).toEqual([]);
  expect(f.look()).not.toEqual(before);
  f.controls.lost = true;
  await f.dispatch(true);
  expect(f.calls).toEqual(["codex-cloud" + f.root]);
  await f.start("--cloud-workers", "0");
  await f.dispatch();
  expect(f.calls).toHaveLength(1);
  expect(f.workers().at(-1)).toMatchObject({ host: "codex", state: "uncertain" });
});

test("preview distinguishes the active worker from the new destination across a pause", async () => {
  const f = await refills(2);
  await f.start("--cloud-workers", "1", "--cloud-provider", "codex");
  await f.dispatch();
  await f.start("--cloud-workers", "1", "--cloud-provider", "claude");
  expect(await f.preview()).toContain("1 · Codex Cloud");
  await f.dispatch(true);
  expect(f.calls).toEqual(["codex-cloud" + f.root]);
  changeCrew("pause", ["--spec", "alpha"], f.crews, f.deps);
  expect(await f.preview()).toContain("1 cloud worker · Claude Code (cloud)");
});

test("a missing profile never sends to the current account or diverts the assignment here", async () => {
  const f = await refills(1);
  f.deps.env = { ...f.deps.env, CODEX_HOME: f.root + "/missing" };
  await f.start("--cloud", "--cloud-provider", "codex", "--workers", "1");
  expect(await f.preview()).toContain("profile is unavailable");
  await f.dispatch(true);
  expect([f.calls, f.usage, f.workers()]).toEqual([[], [], []]);
});

test("a refused assignment stays held after refills stop", async () => {
  const f = await refills(1);
  f.controls.refused = true;
  await f.start("--cloud", "--cloud-provider", "codex");
  await f.dispatch();
  await f.start("--cloud-workers", "0", "--workers", "1");
  await f.dispatch(true);
  await f.dispatch();
  expect(f.calls).toEqual(["codex-cloud" + f.root]);
  expect(f.workers()).toMatchObject([{ host: "codex", state: "withdrawn" }]);
});

test("local launch, wait and takeover need no cloud host", async () => {
  const f = await refills(1);
  await f.start("--workers", "1");
  expect(await f.tick()).toContain("Launched:");
  await f.wait("--timeout", "1m");
  expect(changeCrew("handoff", ["--spec", "alpha"], f.crews, f.deps)).toContain("paused");
  f.deps.env = { CODEX_THREAD_ID: "next" };
  expect(await f.start()).toContain("taken over");
  expect([f.calls, f.usage]).toEqual([[], []]);
});

for (const off of [false, true]) test("a pending move keeps its destination " + (off ? "after refills stop" : "and takes the last opening"), async () => {
  const f = await refills(2), run = f.runs()[0]!;
  await f.start("--cloud-workers", "1", "--cloud-provider", "codex");
  f.add({ workers: [{ id: "source", project: run.project, run: run.id, host: "claude", kind: "execute", spec: "alpha",
    target: "1", title: "alpha execute 1", madeAt: 1, leftAt: 2, cwd: f.lane, state: "ended", closing: {},
    moveToCloud: { destination: { host: "claude", home: f.lane }, notes: [] } }] });
  if (off) await f.start("--cloud-workers", "0");
  const before = f.crews.store.read(), preview = await f.preview();
  expect(preview).toContain(off ? "refills off" : "Codex Cloud");
  expect(preview).toContain("1 (move) · Claude Code (cloud)");
  expect(f.crews.store.read()).toEqual(before);
  expect(f.usage).toEqual([]);
  await f.dispatch();
  expect(f.calls).toEqual(["claude-cloud" + f.lane]);
  expect(f.workers().at(-1)?.target).toBe("1");
});

test("a dead sender retries only on its bound profile after origin clears the old branch and claim", async () => {
  const f = await refills(1);
  await f.start("--cloud", "--cloud-provider", "codex", "--workers", "1");
  const run = f.runs()[0]!, id = "12345678-interrupted", branch = "cloud/alpha-1-12345678";
  f.add({ workers: [{ id, project: run.project, run: run.id, host: "codex", kind: "execute", spec: "alpha",
    target: "1", title: "alpha execute 1", madeAt: 1, state: "starting", sender: "gone", session: "cloud-12345678",
    cloud: { branch, filled: true, profile: { home: f.root } } }] });
  const { run: git } = f.deps.runner;
  let reply = { code: 1, stdout: "", stderr: "offline" };
  f.deps.runner.run = (args, options) => args.includes("ls-remote") && args.includes("refs/heads/" + branch) &&
    args.includes("refs/spec-claims/alpha/1") ? reply : git(args, options);
  await f.dispatch();
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
  for (const ref of ["refs/heads/" + branch, "refs/spec-claims/alpha/1"]) {
    reply = { code: 0, stdout: f.git.head + "\t" + ref, stderr: "" };
    await f.dispatch();
    expect(f.workers()).toHaveLength(1);
  }
  reply = { code: 0, stdout: "", stderr: "" };
  f.deps.env = { ...f.deps.env, CODEX_HOME: f.lane };
  const saved = f.deps.hosts["codex-cloud"];
  f.deps.hosts["codex-cloud"] = { ...saved, unavailable: "offline" };
  await f.dispatch();
  expect(f.workers()).toHaveLength(1);
  f.deps.hosts["codex-cloud"] = saved;
  await f.start("--cloud", "--cloud-provider", "claude");
  await f.dispatch();
  expect(f.workers()).toHaveLength(1);
  f.change({ cloudRefill: run.cloudRefill });
  await f.dispatch();
  expect(f.calls).toEqual(["codex-cloud" + f.root]);
  await f.dispatch();
  expect(f.calls).toHaveLength(1);
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }, { state: "started", host: "codex" }]);
});
