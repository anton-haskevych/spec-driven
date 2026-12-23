import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { claimsOf } from "../../claims/claim-store";
import { hearNews } from "../../crew/move/news";
import { crewStore } from "../../crew/crew-store";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import { bookkeeping, change } from "../../hub/change";
import type { Hub } from "../../hub/open";
import { leftInFiles, moveClaimsAndChanges } from "../../old-files/claims-and-changes";
import { changePlanners } from "../../plan/intents";
import { serializeDoc } from "../../record/document";
import { unsentChanges } from "../../record/unsent";
import { putClaim } from "../claims-in-hub";
import { hubFolder, valueOf } from "../hub-fixture";
import { joinedDocs, phaseDoc, task } from "../record-factories";
import { gitStub } from "../stub-runner";
import { createTree } from "../tree";

const { renameSync, rmSync } = fs;
const MOVED = "Moved to the hub. Restart the other open sessions.";
const SESSION = "0ldc0de1-1234-4567-8912-123456789abc";
const oldClaim = (spec: string, phase: string) => ({ spec, phase, sessionId: SESSION, workspace: "/trees/" + spec, claimedAt: "2026-12-23T01:00:00.000Z" });

// Clones as version 2.101 leaves them: crews in the hub, everything else in files. `app` has an origin.
function world() {
  const home = hubFolder(), tree = createTree("old-files-"), root = fs.realpathSync(tree.root);
  const clone = (name: string) => join(root, name, ".git");
  home.open();
  home.raw((db) => db.run("UPDATE meta SET value = '1' WHERE key = 'min_writer'"));
  const hub = home.open();
  const remember = (name: string, origin?: string) => {
    fs.mkdirSync(join(clone(name), "spec-board"), { recursive: true });
    const project = valueOf(bookkeeping.rememberClone(hub, { commonDir: clone(name), mainDir: join(root, name), ...(origin !== undefined && { origin }) }));
    crewsMoved(name);
    return project;
  };
  const crewsMoved = (name: string) => valueOf(change(hub, (db) => (db.run("INSERT INTO moves (common_dir, move, at) VALUES (?, 'crew', 1)", [clone(name)]), { ok: true, value: undefined, events: "bookkeeping" })));
  const project = remember("app", "git@github.com:org/app.git");
  valueOf(bookkeeping.markRead(hub, project, { claims: 1 }));
  const docs = joinedDocs("tags", [phaseDoc({ id: "1", title: "Colors", tasks: [task({ id: "1.1" }), task({ id: "1.2", text: "Sent before" })] })], { layout: 4 });
  valueOf(change(hub, (db) => {
    for (const [path, doc] of Object.entries(docs)) db.run("INSERT INTO documents (project, path, version, body) VALUES (?, ?, 'v', ?)", [project, path, serializeDoc(doc)]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  const write = (path: string, value: unknown) => tree.write(join("app/.git/spec-board", path), typeof value === "string" ? value : JSON.stringify(value));
  const runner = gitStub({ commonDir: clone("app"), ident: "anton" });
  return {
    home, hub, root, clone, project, remember, write, tree,
    queue: (n: number, command: string, args: object, more: object = {}) => write(`outbox/${n}.json`, { n, command, args, session: SESSION, queuedAt: "2026-12-23T01:00:00.000Z", ...more }),
    move: (self?: string) => moveClaimsAndChanges({ hub, runner, planners: changePlanners, ...(self !== undefined && { self }) }, clone("app")),
    news: (name = "app") => valueOf(hearNews(hub, clone(name))),
    waiting: () => valueOf(unsentChanges(hub, project)),
    files: () => fs.readdirSync(join(clone("app"), "spec-board"), { recursive: true }).map(String).filter((name) => /\.(json|lock)$/.test(name)).sort(),
    [Symbol.dispose]() { home[Symbol.dispose](); tree.cleanup(); },
  };
}

const addTask = (text: string) => ({ spec: "tags", action: "add", phase: "1", texts: [text] });
const minWriter = (hub: Hub) => hub.db.query("SELECT value FROM meta WHERE key = 'min_writer'").get();

test("what the older version still had to send is sent in its order, and what can't be is named and kept", async () => {
  using at = world();
  const tick = { spec: "tags", phase: "1", task: "1.1", text: "Do the thing", evidence: `${"a".repeat(40)} on origin/feat/tags`, at: "2026-12-23T01:00:00.000Z", session: SESSION, tree: "/trees/tags", unpushed: true };
  at.queue(2, "tick", tick);
  at.queue(10, "task", addTask("Written offline"));
  at.queue(3, "set", { spec: "tags", phase: "1", fields: { title: "Names" } }, { refused: "record: this plugin is older than the board's layout; update it" });
  at.queue(4, "set", { spec: "tags", phase: "1", fields: { title: "Late" } }, { refused: "a release is under way", waits: true });
  at.queue(5, "set", { spec: "tags", phase: "9", fields: { title: "No" } }, { refused: "no phase 9 in tags" });
  at.queue(6, "task", addTask("Sent before"));
  at.queue(7, "add", { spec: "tags", title: "Colors", edges: {}, tasks: ["x"] });
  at.write("outbox/8.json", "{ half");
  at.write("outbox/flush.lock/pid", "1");
  expect(await at.move()).toEqual([]);
  expect(at.waiting().map(({ command, args, actor, commonDir, madeAt }) => [command, args, actor?.ref.id, commonDir, madeAt])).toEqual([
    ["tick", tick], ["set", { spec: "tags", phase: "1", fields: { title: "Names" } }], ["set", { spec: "tags", phase: "1", fields: { title: "Late" } }], ["task", addTask("Written offline")],
  ].map((each) => [...each, SESSION, at.clone("app"), Date.parse("2026-12-23T01:00:00.000Z")]));
  expect(at.news()).toEqual([MOVED, "4 board changes of the older version are sent now.",
    "Not sent, and kept in spec-board/moved-to-hub/outbox: set tags 9 (it was refused: no phase 9 in tags), task tags 1 (it is on the board already), add tags (it is on the board already), outbox/8.json (it can't be read)."]);
  expect(at.files().filter((name) => !name.startsWith("moved-to-hub"))).toEqual([]);
  expect(at.files()).toContain("moved-to-hub/outbox/10.json");
  expect(minWriter(at.hub)).toEqual({ value: "2" });

  expect(await at.move()).toEqual([]);
  expect(at.waiting()).toHaveLength(4);
  expect(at.news()).toEqual([]);
});

test("the remote decides who has a phase. A claim it doesn't know is named and not taken for anybody", async () => {
  using at = world();
  for (const phase of ["1", "2"]) at.write(`claims/tags#${phase}.json`, oldClaim("tags", phase));
  at.write("claims/odd.json", "{");
  putClaim(at.hub, at.project, { ...oldClaim("tags", "1"), sessionId: "somebody" }, { user: "taras", sha: "c1" });
  expect(await at.move()).toEqual([]);
  expect(valueOf(claimsOf(at.hub, at.project)).map(({ phase, person }) => [phase, person])).toEqual([["1", "taras"]]);
  expect(at.news()).toEqual([MOVED, `Phase 2 of tags was claimed on this computer only (session ${SESSION}), so everybody sees it as free. Whoever works on it takes it again: claim take tags 2.`]);
});

test("without an origin a claim file is the claim", async () => {
  using at = world();
  const alone = at.remember("alone");
  at.tree.write("alone/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  await at.move();
  expect(valueOf(claimsOf(at.hub, alone))).toMatchObject([{ spec: "tags", phase: "1", session: SESSION, person: "anton", cwd: "/trees/tags" }]);
  expect(at.news("alone")).toEqual([MOVED]);
});

test("only a publication that was not finished is named", async () => {
  using at = world();
  const publication = (name: string, progress?: object) => at.write(`publication-${name}.json`, { entry: { key: "k", generation: "g", progress }, digest: "d" });
  publication("aa");
  publication("bb", { source: "b".repeat(40), warnings: [] });
  await at.move();
  expect(at.news()).toEqual([MOVED, "Publishing the documents of commit bbbbbbb was not finished. Run publish-docs again in its folder."]);
  expect(at.files()).toEqual(["moved-to-hub/publication-aa.json", "moved-to-hub/publication-bb.json"]);
});

test("the workers that can't save any more are named once, except the one that asks", async () => {
  using at = world();
  const run: CrewRun = { id: "r", project: at.project, commonDir: at.clone("app"), spec: "tags", overseer: "o", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 1 };
  const worker = (target: string, session: string): Worker => ({ id: "w" + target, project: at.project, run: "r", host: "claude", kind: "execute", spec: "tags", target, title: "tags execute " + target, madeAt: 1, state: "started", slot: Number(target), session });
  valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, runs: [run], workers: [worker("1", SESSION), worker("2", "bbbbbbbb-1234-4567-8912-123456789abc")] } })));
  await at.move(SESSION);
  expect(at.news()).toEqual([MOVED, "These workers run the older version and can't save anything any more: tags execute 2 (bbbbbbbb). Ask the user to close them. Their crew starts the phases again."]);
});

test("one clone that can't be moved stops no other, and one whose crews still wait stays as it is", async () => {
  using at = world();
  at.remember("site", "git@github.com:org/site.git");
  at.tree.write(`site/.git/spec-board/workspace.legacy-${process.pid}-${crypto.randomUUID()}`, "");
  at.tree.write("site/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  valueOf(bookkeeping.rememberClone(at.hub, { commonDir: at.clone("waits"), mainDir: join(at.root, "waits") }));
  const waits = at.tree.write("waits/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  at.queue(1, "task", addTask("Written offline"));
  expect(await at.move()).toEqual([expect.stringMatching(/^Claims and unsent changes in .*site can't be moved to the hub yet: a command of an older version is still writing here .* The next command tries again\.$/)]);
  expect(at.waiting()).toHaveLength(1);
  expect(leftInFiles(() => ({ ok: true, value: at.home.open() }), at.clone("app"))).toBeUndefined();
  expect(fs.existsSync(waits)).toBeTrue();
  expect(leftInFiles(() => ({ ok: true, value: { ...at.home.open(), close() {} } }), at.clone("waits"))).toContain("left claims or unsent board changes in files here");
});

test("a move that dies at any step goes on with the next command and brings everything in once", async () => {
  let deaths = 0;
  for (let step = 1; ; step++) {
    using at = world();
    at.queue(1, "task", addTask("One"));
    at.queue(2, "task", addTask("Two"));
    at.write("claims/tags#1.json", oldClaim("tags", "1"));
    let writes = 0;
    const died = () => { if (++writes >= step) throw Error("the process died"); };
    const active = [
      spyOn(fs, "renameSync").mockImplementation((from, to) => { died(); renameSync(from, to); }),
      spyOn(fs, "rmSync").mockImplementation((path, options) => { died(); rmSync(path, options); }),
    ];
    await at.move().catch(() => {});
    const dead = writes >= step;
    for (const spy of active) spy.mockRestore();
    if (dead) deaths++;
    // A lock its dead process left is cleared with it. Here the process lives on.
    fs.rmSync(join(at.clone("app"), "spec-board/workspace.lock"), { force: true });
    expect(await at.move(), `after dying at step ${step}`).toEqual([]);
    expect(at.waiting().map(({ args }) => args), `after dying at step ${step}`).toEqual([addTask("One"), addTask("Two")]);
    expect(at.files().filter((name) => !name.startsWith("moved-to-hub") && !name.startsWith("lock-owner"))).toEqual([]);
    if (!dead) break;
  }
  expect(deaths).toBeGreaterThan(3);
});
