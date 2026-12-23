import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { changeCrew, startOrTakeOver } from "../commands/crew/start-crew";
import type { SpecBranchStarter } from "../commands/crew/spec-branch";
import { projectCrews } from "../crew/project-crews";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { finish } from "../crew/rules/takeover";
import { SETTINGS_FILE } from "../playbook/settings";
import { withCaller } from "../runtime/caller-context";
import { LOCAL_CODEX } from "../runtime/sessions";
import { CREW_NOW, fastCrewDeps } from "./crew-fake-deps";
import { liveSession } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import { createTree, type Tree } from "./tree";

const OWN = "48777164-0d07-4950-a27e-f5187ba29739", OTHER = "4efef1e3-0f75-4623-beeb-95b1e6509824", THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824";
const cut: SpecBranchStarter = async (_, spec) => ({ ok: true, lines: ["Spec branch: feat/" + spec] });

let tree: Tree, home: ReturnType<typeof hubFolder>;
beforeEach(() => { tree = createTree("start-crew-"); home = hubFolder(); });
afterEach(() => { home[Symbol.dispose](); tree.cleanup(); });

function clone(folder = "crm") {
  tree.write(folder + "/.git/HEAD", "");
  const root = join(realpathSync(tree.root), folder);
  const depsOf = (session: string, live: string[]) => fastCrewDeps(root, { env: { CLAUDE_CODE_SESSION_ID: session }, sessions: live.map((sessionId) => liveSession({ sessionId, cwd: root, status: "busy" })),
    gitAnswers: [[["git", "remote", "get-url", "origin"], { stdout: "git@github.com:anton/crm.git\n" }],
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${root}\nHEAD ${"a".repeat(40)}\nbranch refs/heads/main\n` }]] });
  const crews = valueOf(projectCrews(home.open(), root, depsOf(OWN, []).runner, () => CREW_NOW.getTime()));
  const start = (args: string[], session = OWN, live = [session], branch = cut) => startOrTakeOver(root, args, crews, depsOf(session, live), branch);
  const change = (step: "pause" | "resume" | "handoff", session = OWN) => changeCrew(step, ["--spec", "tags"], crews, depsOf(session, []));
  const runs = () => crews.store.read().runs;
  const add = (given: { workers?: Worker[]; runs?: CrewRun[] }) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, ...given.workers ?? []], runs: [...all.runs, ...given.runs ?? []] } })));
  return { root, crews, depsOf, start, change, runs, add };
}

const worker = (run: string, more: Partial<Worker> = {}): Worker => ({ id: "w-" + run, project: "github.com/anton/crm", run, host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1",
  madeAt: 1, state: "started", slot: 1, session: "c0ffee12", ...more });

test("a crew starts with the project's limits, a flag beats them, and it gets a new id each time", async () => {
  tree.write(join("crm", SETTINGS_FILE), "---\ncrew:\n  workers: 5\n  babysitters: 1\n---\n");
  const { start, runs, crews } = clone();
  expect(await start(["--spec", "tags", "--babysitters", "0"])).toBe(`Spec branch: feat/tags\nCrew: started for spec-tests · overseer ${OWN} · 5 workers, 0 babysitters`);
  expect(await start(["--spec", "tags"])).toStartWith("Crew: already yours");
  const [first] = runs();
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [valueOf(finish(first!, OWN, 7))] } })));
  await start(["--spec", "tags"]);
  expect(runs()).toMatchObject([{ state: "finished", finishedAt: 7 }, { state: "running", spec: "tags" }]);
  expect(runs()[1]?.id).not.toBe(first?.id);
});

test("an overseer that ended is replaced at once, one that works only when the user asked", async () => {
  const { start, runs } = clone();
  await start(["--spec", "tags"], OTHER);
  expect(await start(["--spec", "tags"], OWN, [OWN, OTHER])).toBe(`crew start: session ${OTHER} directs this crew. It moves when the user asks for it`);
  expect(await start(["--spec", "tags", "--replace", "somebody"], OWN, [OWN, OTHER])).toContain("Look again");
  expect(runs()[0]?.overseer).toBe(OTHER);
  expect(await start(["--spec", "tags", "--replace", OTHER], OWN, [OWN, OTHER])).toStartWith("Crew: taken over from " + OTHER);
  // The old one had closed, so nobody has to say anything.
  expect(await start(["--spec", "tags"], OTHER)).toStartWith("Crew: taken over from " + OWN);
});

test("the other app takes a paused crew with its running workers, and it stays paused until somebody resumes it", async () => {
  const { root, crews, start, change, runs, add, depsOf } = clone();
  await start(["--spec", "tags"]);
  add({ workers: [worker(runs()[0]!.id)] });
  expect(change("pause", OTHER)).toContain("paused");
  const codex = { own: { source: LOCAL_CODEX, id: THREAD }, sessions: [], revision: "r" };
  const asCodex = (args: string[]) => withCaller(codex, () => startOrTakeOver(root, args, crews, { ...depsOf("", [OWN]), env: { CODEX_THREAD_ID: THREAD } }, cut));
  expect(await asCodex(["--spec", "tags"])).toContain("It moves when the user asks for it");
  expect(await asCodex(["--spec", "tags", "--replace", OWN])).toContain("paused. When the user wants it to go on: crew resume --spec tags");
  expect(runs()).toMatchObject([{ overseer: "codex-" + THREAD, state: "paused" }]);
  expect(crews.store.read().workers).toMatchObject([{ state: "started", run: runs()[0]!.id, slot: 1 }]);
  expect(change("resume")).toContain("another session took this crew over");
  expect(withCaller(codex, () => changeCrew("resume", ["--spec", "tags", "--controller", "from an old conversation"], crews, { ...depsOf("", []), env: { CODEX_THREAD_ID: THREAD } }))).toContain("running");
});

test("a crew that was handed off waits, and the next session just takes it", async () => {
  const { start, change, runs } = clone();
  await start(["--spec", "tags"]);
  expect(change("handoff", OTHER)).toContain("another session directs this crew");
  change("handoff");
  expect(runs()[0]).toMatchObject({ state: "paused" });
  expect(runs()[0]?.overseer).toBeUndefined();
  expect(change("resume")).toContain("Take it over first");
  expect(await start(["--spec", "tags"], OTHER, [OWN, OTHER])).toStartWith("Crew: taken over for");
});

test("no crew starts on a spec while the board's crew works there, when its branch can't be cut, or when another start was faster", async () => {
  const { crews, start, runs, add } = clone();
  await start([]);
  add({ workers: [worker(runs()[0]!.id)] });
  let cuts = 0;
  const counted: SpecBranchStarter = async () => ({ ok: ++cuts > 1, lines: ["feat/tags exists already"] });
  expect(await start(["--spec", "tags"], OWN, [OWN], counted)).toContain("the board's crew has a worker on phase 1 of tags");
  expect(cuts).toBe(0);
  expect(await start(["--spec", "labels"], OWN, [OWN], counted)).toBe("crew start: feat/tags exists already");
  const faster: SpecBranchStarter = async () => {
    add({ runs: [{ ...runs()[0]!, id: "r2", spec: "labels", overseer: OTHER }] });
    return { ok: true, lines: [] };
  };
  expect(await start(["--spec", "labels"], OWN, [OWN], faster)).toBe(`crew start: this crew was started already by session ${OTHER}`);
  expect(crews.store.read().runs).toHaveLength(2);
});

test("two clones of one project have a crew each, and a damaged claim in one gives up none of its workers", async () => {
  const first = clone(), second = clone("crm-2");
  await first.start(["--spec", "tags"]);
  await second.start(["--spec", "tags"]);
  expect(first.runs().map(({ commonDir }) => commonDir)).toEqual([join(first.root, ".git"), join(second.root, ".git")]);
  second.add({ workers: [worker(second.runs()[1]!.id, { cwd: "/trees/tags", claimedAt: 5 })] });
  tree.write("crm-2/.git/spec-board/claims/tags#1.json", "{ damaged");
  expect(first.crews.store.read().claims).toMatchObject([{ spec: "tags", phase: "1", session: "c0ffee12" }]);
  expect(() => second.crews.store.read()).toThrow("tags#1.json");
});

test("nobody takes a crew over without a list of sessions, or after somebody faster", async () => {
  const { root, crews, start, runs, depsOf } = clone();
  await start(["--spec", "tags"], OTHER);
  const next = (liveSessions: ReturnType<typeof depsOf>["liveSessions"]) => startOrTakeOver(root, ["--spec", "tags"], crews, { ...depsOf(OWN, []), liveSessions }, cut);
  expect(await next(() => ({ ok: false, reason: "no list" }))).toContain("not taking over");
  expect(runs()[0]?.overseer).toBe(OTHER);
  expect(await next(() => {
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((run) => ({ ...run, overseer: "faster" })) } })));
    return { ok: true, value: [liveSession({ sessionId: OWN })] };
  })).toContain("somebody else took this crew over meanwhile");
  expect(runs()[0]?.overseer).toBe("faster");
});
