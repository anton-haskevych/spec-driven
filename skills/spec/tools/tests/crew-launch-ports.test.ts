import type { Seamed } from "../core/git-seams";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { FIELDS_LAYOUT } from "../record/layout";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { phaseDoc, specDoc } from "./record-factories";
import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lookAfterAll } from "../crew/actions/tick";
import { launch } from "../crew/actions/launch";
import { workerRow } from "../crew/actions/worker-row";
import { runAction } from "../core/run-action";
import { launchPorts, type LaunchWorld, type Told } from "../crew/launch-ports";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { workerPorts } from "../crew/worker-ports";
import type { Placement } from "../trees/place";
import { CREW_NOW, fastCrewDeps } from "./crew-fake-deps";
import { crewsInMemory } from "./simulator/crews-in-memory";
import { createTree, type Tree } from "./tree";

const run: CrewRun = { id: "r1", project: "crm", commonDir: "/crm/.git", spec: "tags", overseer: "o1", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 0 };

let folder: Tree | undefined;
afterEach(() => folder?.cleanup());

// One worker that has its slot, in a crew whose host is a stub of `claude --bg`.
function starting({ origin, kind = "execute", target = "1", told = {}, ...world }: Partial<LaunchWorld> & Partial<Pick<Worker, "kind" | "target">> & { origin?: string; told?: Partial<Told> } = {}) {
  folder = createTree("launch-ports-");
  folder.write("tree/.git", "gitdir: elsewhere\n");
  const tree = join(folder.root, "tree"), briefs = join(folder.root, "briefs");
  const deps = fastCrewDeps("/crm", {
    claude: [[["claude", "--bg"], { stdout: "backgrounded · c0ffee12 · tags execute 1\n" }]],
    gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: "abc123\n" }], [["git", "remote", "get-url", "origin"], origin ? { stdout: origin } : { code: 2, stderr: "No such remote" }], [["ps", "-axo", "pid=,pgid=,ppid=,lstart=,comm="], { stdout: `${process.pid} ${process.pid} 1 Mon Oct 12 21:00:00 2026 bun\n` }]],
  });
  const added: Placement = { kind: "added", path: tree, branch: "feat/tags", how: "created", setup: { copied: [] }, bootstrap: "fresh-tree" };
  const row: Worker = { id: "w1", project: "crm", run: "r1", host: "claude", kind, spec: "tags", target, title: `tags ${kind} ${target}`, madeAt: CREW_NOW.getTime(), state: "starting" };
  const store = crewsInMemory({ runs: [run], workers: [row] }, () => []);
  const asked = workerPorts({ deps, store, folderOf: () => "/crm", foundInPlan: () => undefined });
  store.change((crews) => ({ ok: true, value: { ...crews, workers: [{ ...row, sender: asked.me }] } }));
  const ports = launchPorts({ deps, store, briefs, placeTree: async () => ({ ok: true, value: added }),
    toldTo: () => ({ hold: false, notes: ["Merge main first"], ...told }), objection: async () => undefined, ...world });
  const workers = Object.assign(asked, ports, { instructionsFor: () => ({ ok: true as const, value: { ids: [], lines: [] } }) });
  const start = () => runAction(workerRow(store, "o1", "w1"), launch(workers));
  const settle = () => lookAfterAll({ store, workers, by: "o1" });
  const sent = () => deps.runner.calls.find(([command, flag]) => command === "claude" && flag === "--bg");
  return { start, settle, sent, ports, tree, briefs, deps, saved: () => store.read().workers[0]! };
}

test("looking after the same process's reservation leaves placement to its launch", async () => {
  const f = starting();
  await f.settle();
  expect(f.saved().state).toBe("starting");
  expect(f.saved().cwd).toBeUndefined();
  expect(f.sent()).toBeUndefined();
  await f.start();
  expect(f.saved().state).toBe("started");
});

test("a worker starts in its folder and is told its work, its notes and what is new there", async () => {
  const { start, sent, saved, ports, tree, briefs } = starting();
  await start();
  expect(saved()).toMatchObject({ state: "started", session: "c0ffee12", cwd: tree, branch: "feat/tags", launch: { head: "abc123", revision: "r", home: "/nonexistent-claude-home" } });
  expect(ports.placementOf({ id: "w1" })).toContain(`Tree: ${tree} · feat/tags`);
  expect(sent()).toContain("/spec-driven:spec execute tags 1");
  const brief = readFileSync(join(briefs, "tags#1.md"), "utf8");
  expect(brief).toContain("started by the overseer session o1");
  expect(brief).toContain("- Merge main first\n- Fresh tree: work through gate fresh-tree");
});

test("a worker for a held PR keeps the hold and the review it is sent for", async () => {
  const { start, sent, saved, briefs } = starting({ kind: "babysit", target: "B", told: { hold: true, review: "7 of #12" } });
  await start();
  expect(saved().launch).toMatchObject({ hold: true, review: "7 of #12" });
  expect(sent()).toContain("/spec-driven:spec babysit tags B hold");
  expect(readdirSync(briefs)).toEqual(["tags#pr-B.md"]);
  const brief = readFileSync(join(briefs, "tags#pr-B.md"), "utf8");
  expect(brief).toContain("hold-for-review");
  expect(brief).toContain("babysit.md");
  expect(brief).not.toMatch(/execute\.md|overseer handles the PR/);
});

test("a new sitter after approval can receive the configured default without a launch hold", async () => {
  const at = starting({ kind: "babysit", target: "B", told: { notes: ["Reviewer approved #12: merge on green"] } });
  folder!.write("tree/docs/specs/_playbook/settings.md", "---\npr:\n  ship: hold-for-review\n---\n");
  await at.start();
  expect(at.sent()).toContain("/spec-driven:spec babysit tags B");
  expect(at.saved().launch?.hold).toBeUndefined();
  const brief = readFileSync(join(at.briefs, "tags#pr-B.md"), "utf8");
  expect(brief).toContain("hold-for-review (settings pr.ship)");
  expect(brief).toContain("Reviewer approved #12");
  expect(brief).toContain("babysit.md");
});

test.each([true, false])("board hold present: %s, clearing uses settings despite file auto", async held => {
  const at = starting({ origin: "/origin.git" });
  const record = fakeRecord();
  Object.assign(at.deps, { seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } } satisfies Seamed);
  seedRecord(record, {
    [specDocPath("tags")]: specDoc({ name: "tags", layout: FIELDS_LAYOUT, ...(held && { ship: "hold-for-review" }) }),
    [phaseDocPath("tags", "1")]: phaseDoc(),
  });
  folder!.write("tree/docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\npr:\n  ship: hold-for-review\n---\n");
  folder!.write("tree/docs/specs/tags/CLAUDE.md", "---\nship: auto\n---\n# Tags\n");
  folder!.write("tree/docs/specs/tags/progress.md", "# Progress\n");
  await at.start();
  const brief = readFileSync(join(at.briefs, "tags#1.md"), "utf8");
  expect(brief).toContain(held ? "hold-for-review. The overseer" : "hold-for-review (settings pr.ship)");
});

test("the brief has the spec's ship mode, else the project's, and the folder is asked for in the name of the crew's person", async () => {
  const asked: unknown[] = [];
  for (const [ship, said] of [["", "hold-for-review (settings pr.ship)"], ["ship: auto\n", "auto"]] as const) {
    const at = starting({ placeTree: async (...given) => {
      asked.push(given.at(-1));
      return { ok: true, value: { kind: "found", path: at.tree, branch: "feat/tags" } };
    } });
    folder!.write("tree/docs/specs/_playbook/settings.md", "---\npr:\n  ship: hold-for-review\n---\n");
    folder!.write("tree/docs/specs/tags/CLAUDE.md", `---\nstatus: active\n${ship}---\n# Tags\n`);
    folder!.write("tree/docs/specs/tags/progress.md", "# Progress\n");
    await at.start();
    expect(readFileSync(join(at.briefs, "tags#1.md"), "utf8")).toContain(`Ship mode for this spec: ${said}. `);
    folder!.cleanup();
  }
  expect(asked).toEqual([expect.objectContaining({ onlyFor: "anton" }), expect.objectContaining({ onlyFor: "anton" })]);
});

test("a start that can't be prepared gives its place back", async () => {
  const { start, saved } = starting({ placeTree: () => Promise.reject(Error("disk full")) });
  await start();
  expect(saved()).toMatchObject({ state: "withdrawn", leftWhy: "it could not be prepared: Error: disk full" });
});

test("nothing is sent when the board says no in the meantime, or when its folder is busy", async () => {
  const late = starting({ objection: async (worker) => `phase ${worker.target} was finished in ${worker.branch}` });
  await late.start();
  expect(late.saved()).toMatchObject({ state: "withdrawn", leftWhy: "phase 1 was finished in feat/tags" });
  expect([late.sent(), existsSync(late.briefs)]).toEqual([undefined, false]);
  folder?.cleanup();
  const busy = starting({ placeTree: async () => ({ ok: true, value: { kind: "busy", path: "/trees/x", branch: "b", holder: "somebody" } }) });
  await busy.start();
  expect(busy.saved()).toMatchObject({ state: "withdrawn", leftWhy: "/trees/x is busy, somebody; not launched" });
  expect(busy.sent()).toBeUndefined();
});
