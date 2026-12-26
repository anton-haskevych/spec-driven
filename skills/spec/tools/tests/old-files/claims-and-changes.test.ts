import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { claimsOf } from "../../claims/claim-store";
import { hearNews } from "../../crew/move/news";
import { crewStore } from "../../crew/crew-store";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import { bookkeeping, change } from "../../hub/change";
import type { Hub } from "../../hub/open";
import { bringOlder, leftInFiles, moveClaimsAndChanges } from "../../old-files/claims-and-changes";
import { planWrites, type RecordOp } from "../../record/plan-writes";
import type { BoardHistory } from "../../old-files/landed";
import { blobVersion } from "../../record/document";
import { sendGroup } from "../../sync/send";
import { stepTo, storedTip, storeStep } from "../../record/confirmed";
import { plannersOfOldVersions } from "../../plan/intents";
import { sendPlanning } from "../../sync/sender-ports";
import { displacedChanges } from "../../record/displaced";
import { unsentChanges } from "../../record/unsent";
import { sessionDocPath } from "../../sessions/session-doc";
import { putClaim } from "../claims-in-hub";
import { legacyClaudeRef } from "../../sessions/own";
import { hubFolder, valueOf } from "../hub-fixture";
import { docOf, fakeRecord, historyOf, seedRecord, viewOfTexts } from "../fake-record";
import { joinedDocs, phaseDoc, sessionDoc, task } from "../record-factories";
import { gitStub } from "../stub-runner";
import { createTree } from "../tree";

const { renameSync, rmSync } = fs;
const MOVED = "Moved to the hub. Restart the other open sessions.";
const SESSION = "0ldc0de1-1234-4567-8912-123456789abc";
// In the middle of a second, because a commit knows only whole ones.
const QUEUED = Date.parse("2026-12-23T01:00:00.700Z");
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
  // The board as the remote has it, and when each commit was made.
  const record = fakeRecord(), made = new Map<string, number>();
  let away: string | undefined;
  seedRecord(record, joinedDocs("tags", [phaseDoc({ id: "1", title: "Colors", tasks: ["1.1", "1.2", "1.3", "1.4"].map((id) => task({ id })) })], { layout: 4 }));
  const viewAt = (sha: string | undefined) => viewOfTexts(record.filesAt(sha), sha ? { kind: "at", sha } : { kind: "absent" });
  // Version 2.101 wrote what the session did last into the same commit.
  const land = (command: string, args: object, second = Math.floor(QUEUED / 1000)) => {
    const now = viewAt(record.tip), planned = plannersOfOldVersions[command]!(args)!(now);
    if (!("ops" in planned)) throw Error(JSON.stringify(planned));
    const ref = legacyClaudeRef(SESSION), stamp: RecordOp = { op: now.version(sessionDocPath(ref)) ? "replace" : "create", path: sessionDocPath(ref), doc: sessionDoc({ ref, title: `at ${second} ${made.size}` }) };
    const written = planWrites(now, [...planned.ops, stamp], () => []);
    if (written.kind !== "planned") throw Error(JSON.stringify(written));
    made.set(record.landFromAnotherMachine(written.changes), second);
  };
  const read: string[] = [];
  const history = (): BoardHistory => {
    const versions = (sha: string | undefined) => new Map([...record.filesAt(sha)].map(([path, text]) => [path, blobVersion(text)]));
    const shas: string[] = [];
    for (let sha = record.tip; sha !== undefined; sha = record.commits.get(sha)?.parent) shas.unshift(sha);
    return {
      since(second) {
        const first = shas.findIndex((sha) => (made.get(sha) ?? 0) >= second), later = first < 0 ? [] : shas.slice(first), parent = later[0] && record.commits.get(later[0])?.parent;
        return { before: versions(parent), steps: later.map((sha) => {
          const before = versions(record.commits.get(sha)?.parent), after = versions(sha);
          return { second: made.get(sha) ?? 0, changed: new Map([...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).map((path) => [path, after.get(path)])) };
        }) };
      },
      read(version) {
        const [path, text] = shas.flatMap((sha) => [...record.filesAt(sha)]).find(([, each]) => blobVersion(each) === version)!;
        read.push(path);
        return text;
      },
    };
  };
  const asked: string[] = [];
  const ask = async (commonDir: string) => {
    asked.push(commonDir);
    await Bun.sleep(1);
    return away === undefined ? { ok: true, value: history() } as const : { ok: false, reason: away } as const;
  };
  const write = (path: string, value: unknown) => tree.write(join("app/.git/spec-board", path), typeof value === "string" ? value : JSON.stringify(value));
  // A clone without an origin says so.
  const gitIn = (name: string) => gitStub({ commonDir: clone(name), ident: "anton", ...(name === "alone" && { answers: [[["git", "remote", "get-url", "origin"], { code: 2 }]] }) });
  return {
    home, hub, root, clone, project, remember, write, tree, land, asked, read,
    setAway: (reason?: string) => away = reason,
    save: (command: string, args: object, actor: object = {}) => valueOf(change(hub, () => ({ ok: true, value: undefined, events: [{ project, kind: "change-saved", text: command }],
      unsent: [{ project, commonDir: clone("app"), kind: command, args, actor: JSON.stringify(actor), marker: crypto.randomUUID() }] }))),
    queue: (n: number, command: string, args: object, more: object = {}) => write(`outbox/${n}.json`, { n, command, args, session: SESSION, queuedAt: new Date(QUEUED).toISOString(), ...more }),
    // The sender of this version. It reads the board by itself.
    send: () => {
      const read = async () => {
        const waiting = new Set(valueOf(unsentChanges(hub, project)).map(({ marker }) => marker));
        const step = valueOf(stepTo(historyOf(record), project, valueOf(storedTip(hub, project)), record.tip!, true, waiting));
        if (typeof step !== "string") valueOf(storeStep(hub, project, step));
        return undefined;
      };
      return sendGroup({ hub, project, record, ...sendPlanning, history: () => historyOf(record), now: () => 1, bring: () => ({ kind: "pushed" }), refresh: read,
        bringOlder: (clones) => bringOlder({ hub, runner: gitIn("app"), ask, planning: sendPlanning }, project, clones) });
    },
    phase: () => docOf(record, "specs/tags/phases/1.json"),
    move: ({ self, name = "app" }: { self?: string; name?: string } = {}) => moveClaimsAndChanges({ hub, runner: gitIn(name), ask, planning: sendPlanning, ...(self !== undefined && { self }) },
      { commonDir: clone(name), project: hub.db.query<{ project: string }, [string]>("SELECT project FROM clones WHERE common_dir = ?").get(clone(name))!.project }),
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
  at.write("outbox/8.json", "{ half");
  at.write("outbox/flush.lock/pid", "1");
  expect(await at.move()).toEqual([]);
  expect(at.waiting().map(({ command, args, actor, commonDir, madeAt }) => [command, args, actor?.ref.id, commonDir, madeAt])).toEqual([
    ["tick", tick], ["set", { spec: "tags", phase: "1", fields: { title: "Names" } }], ["set", { spec: "tags", phase: "1", fields: { title: "Late" } }], ["task", addTask("Written offline")],
  ].map((each) => [...each, SESSION, at.clone("app"), QUEUED]));
  expect(at.news()).toEqual([MOVED, "4 board changes of the older version are sent now.",
    "Not sent, and kept in spec-board/moved-to-hub/outbox: set on tags phase 9 (title No) (it was refused: no phase 9 in tags), outbox/8.json (it can't be read)."]);
  expect(at.files().filter((name) => !name.startsWith("moved-to-hub"))).toEqual([]);
  expect(at.files()).toContain("moved-to-hub/outbox/10.json");
  expect(minWriter(at.hub)).toEqual({ value: "2" });

  expect(await at.move()).toEqual([]);
  expect(at.waiting()).toHaveLength(4);
  expect(at.news()).toEqual([]);
});

const split = { spec: "tags", id: "1", titles: ["Rest"], items: [[2]] };
const ask = { spec: "tags", phase: "1", question: "Which blue?", at: "2026-12-23T01:00:00Z", by: "anton" };

test("a change that landed before its answer got lost is not made again, whatever happened to it since", async () => {
  using at = world();
  const landed: [string, object][] = [["task", addTask("Landed")], ["add", { spec: "tags", title: "Fonts", edges: {}, tasks: ["x"] }], ["split", split], ["ask", ask],
    ["set", { spec: "tags", phase: "1", fields: { title: "Hues" } }]];
  for (const [index, [command, args]] of landed.entries()) {
    at.queue(index + 1, command, args, command === "split" ? { refused: "Phase 1 is done" } : {});
    at.land(command, args);
  }
  at.land("task", { spec: "tags", action: "edit", phase: "1", task: "1.5", text: "Reworded by Taras" });
  at.land("set", { spec: "tags", phase: "1", fields: { title: "Taras' title" } });
  at.land("answer", { spec: "tags", id: "q1", text: "navy", by: "taras", at: "2026-12-23T02:00:00Z" });
  await at.move();
  expect(at.waiting()).toEqual([]);
  expect(at.news()).toEqual([MOVED, "5 board changes of the older version were on the board already."]);
});

test("a clear of a note that landed is done with, and one that never did spares the note that is there now", async () => {
  for (const hasLanded of [true, false]) {
    using at = world();
    const note = { spec: "tags", phase: "1", at: "2026-12-23T00:30:00Z", by: "s1", note: "Before" }, clear = { spec: "tags", phase: "1", at: "2026-12-23T01:00:00Z", by: SESSION };
    at.land("note", note);
    at.queue(1, "note", clear);
    if (hasLanded) at.land("note", clear);
    at.land("note", { ...note, at: "2026-12-23T01:00:00Z", by: "s2", note: "The successor's" });
    await at.move();
    await at.send();
    expect([at.waiting(), valueOf(displacedChanges(at.hub, at.project)).map(({ args }) => JSON.parse(args))]).toEqual([[], hasLanded ? [] : [clear]]);
    expect(at.phase()).toMatchObject({ handoff: { by: "s2", note: "The successor's" } });
  }
});

test("a change is recognized when others changed the same documents between its making and its landing", async () => {
  using at = world();
  const phase = { spec: "tags", title: "Fonts", edges: {}, tasks: ["x"] };
  at.queue(1, "task", addTask("Mine"));
  at.queue(2, "add", phase);
  at.queue(3, "ask", ask);
  at.land("task", addTask("Taras' task"));
  at.land("add", { ...phase, title: "Taras' phase" });
  at.land("ask", { ...ask, phase: "2", question: "Taras' question?" });
  at.land("task", addTask("Mine"));
  at.land("add", phase);
  at.land("ask", ask);
  await at.move();
  expect(at.waiting()).toEqual([]);
});

test("a change that only looks like one on the board is still sent", async () => {
  using at = world();
  at.land("card", { action: "tag-set", name: "colors", fields: { kind: "theme" } }, QUEUED / 1000 - 90);
  at.land("task", addTask("Same words"), QUEUED / 1000 - 60);
  at.land("task", addTask("Twice on purpose"));
  at.queue(1, "task", addTask("Same words"));
  at.queue(2, "task", addTask("Twice on purpose"));
  at.queue(3, "task", addTask("Twice on purpose"));
  // On the board as it was, these two would change nothing.
  at.queue(4, "task", { spec: "tags", action: "drop", phase: "1", task: "1.9" });
  at.queue(5, "card", { action: "tag-set", name: "colors", fields: { kind: "theme" } });
  await at.move();
  expect(at.waiting().map(({ args }) => args)).toEqual([addTask("Same words"), addTask("Twice on purpose"), { spec: "tags", action: "drop", phase: "1", task: "1.9" }, { action: "tag-set", name: "colors", fields: { kind: "theme" } }]);
});

test("without an answer from the remote everything stays in files and is said so. Later it goes before what was changed meanwhile", async () => {
  using at = world();
  at.setAway("could not resolve host");
  at.queue(1, "task", addTask("Old one"));
  at.queue(2, "task", addTask("Old two"));
  at.write("claims/tags#2.json", oldClaim("tags", "2"));
  const before = at.files();
  expect(await at.move()).toEqual(["2 board changes and 1 claim of the older version stay in files here, because the remote didn't answer (could not resolve host). The next command that changes something asks again."]);
  expect([at.files(), at.waiting(), at.news()]).toEqual([before, [], []]);

  at.save("task", addTask("New"));
  at.setAway();
  expect(await at.move()).toEqual([]);
  expect(at.waiting().map(({ args }) => args)).toEqual([addTask("Old one"), addTask("Old two"), addTask("New")]);
});

const retitle = (title: string) => ({ spec: "tags", phase: "1", fields: { title } });

test("the sender lets nothing go before what an older version left in files, so the newer title stays", async () => {
  using at = world();
  at.setAway("could not resolve host");
  at.queue(1, "set", retitle("Older title"));
  await at.move();
  at.save("set", retitle("Newer title"));
  // A failed read is not repeated for a minute. Meanwhile the board itself can be reached again.
  expect(await at.send()).toEqual({ kind: "blocked", reason: expect.stringContaining("the remote didn't answer (could not resolve host)") });
  expect(at.phase()).toMatchObject({ title: "Colors" });
  at.setAway();
  expect(await at.send()).toEqual({ kind: "sent", count: 2 });
  expect(at.phase()).toMatchObject({ title: "Newer title" });
  expect([at.waiting(), at.news()]).toEqual([[], [MOVED, "1 board change of the older version is sent now."]]);
});

test("a file that can't be read is named with what to do, to whoever asks, and once it can be read everything goes in order", async () => {
  using at = world();
  at.queue(1, "set", retitle("Older title"));
  const locked = join(at.clone("app"), "spec-board/outbox/2.json");
  at.queue(2, "task", addTask("Old"));
  fs.chmodSync(locked, 0o000);
  const named = `${locked} can't be read (EACCES). Make it readable, or move it to another folder when nothing in it matters`;
  expect(await at.move()).toEqual([expect.stringContaining(named)]);
  expect(leftInFiles(() => ({ ok: true, value: { ...at.home.open(), close() {} } }), at.clone("app"))).toContain(named);
  at.save("set", retitle("Newer title"));
  expect(await at.send()).toEqual({ kind: "blocked", reason: expect.stringContaining(named) });
  expect([at.waiting().map(({ problem }) => problem), at.asked]).toEqual([[expect.stringContaining(named)], []]);
  fs.chmodSync(locked, 0o644);
  expect(await at.send()).toEqual({ kind: "sent", count: 3 });
  expect(at.phase()).toMatchObject({ title: "Newer title" });
});

test("an old change costs as little on a board that moved on a lot as on a quiet one", async () => {
  const readFor = async (commits: number) => {
    using at = world();
    for (let i = 0; i < commits; i++) at.land("card", { action: "tag-set", name: `tag-${i}`, fields: { kind: "theme" } });
    at.queue(1, "task", addTask("Never landed"));
    await at.move();
    expect(at.waiting()).toHaveLength(1);
    return at.read;
  };
  const quiet = await readFor(1);
  expect(quiet.length).toBeLessThan(5);
  expect(await readFor(60)).toEqual(quiet);
});

test("commands that start together bring everything in once and say nothing wrong", async () => {
  using at = world();
  at.queue(1, "task", addTask("Once"));
  expect(await Promise.all([at.move(), at.move(), at.move()])).toEqual([[], [], []]);
  expect([at.waiting().length, at.asked.length]).toEqual([1, 1]);
});

test("the remote decides who has a phase. A claim it doesn't know is named and not taken for anybody", async () => {
  using at = world();
  for (const phase of ["1", "2"]) at.write(`claims/tags#${phase}.json`, oldClaim("tags", phase));
  at.write("claims/odd.json", "{");
  putClaim(at.hub, at.project, { ...oldClaim("tags", "1"), sessionId: "somebody" }, { user: "taras", sha: "c1" });
  expect(await at.move()).toEqual([]);
  expect(valueOf(claimsOf(at.hub, at.project)).map(({ phase, person }) => [phase, person])).toEqual([["1", "taras"]]);
  expect(at.news()).toEqual([MOVED, `Phase 2 of tags is free for everybody else, but session ${SESSION} had it here. If it still works on it: claim take tags 2.`]);
});

test("without an origin a claim file is the claim", async () => {
  using at = world();
  const alone = at.remember("alone");
  at.tree.write("alone/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  at.setAway("nobody may ask");
  expect(await at.move({ name: "alone" })).toEqual([]);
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

test("the workers that can't save any more are named once, except the one that asks, also when the first command died right after it stopped them", async () => {
  for (const isKilled of [false, true]) {
    using at = world();
    const run: CrewRun = { id: "r", project: at.project, commonDir: at.clone("app"), spec: "tags", overseer: "o", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 1 };
    const worker = (target: string, session: string, madeAt = 1): Worker => ({ id: "w" + target, project: at.project, run: "r", host: "claude", kind: "execute", spec: "tags", target, title: "tags execute " + target, madeAt, state: "started", slot: Number(target), session });
    valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, runs: [run], workers: [worker("1", SESSION), worker("2", "bbbbbbbb-1234-4567-8912-123456789abc")] } })));
    if (isKilled) {
      valueOf(bookkeeping.stopOlderPlugins(at.hub, 5));
      valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, worker("3", "cccccccc-1234-4567-8912-123456789abc", 6)] } })));
    }
    // Saved while the remote was away, so the sender moves the clone later and not this session.
    valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, worker("4", "dddddddd-1234-4567-8912-123456789abc")] } })));
    at.save("task", addTask("New"), { actor: { ref: legacyClaudeRef("dddddddd-1234-4567-8912-123456789abc"), host: "mac" } });
    await at.move({ self: SESSION });
    expect(at.news()).toEqual([MOVED, "These workers run the older version and can't save anything any more: tags execute 2 (bbbbbbbb). Ask the user to close them. Their crew starts the phases again."]);
  }
});

test("a clone waits while an older version writes there or its crews still wait, and nobody else's files are touched", async () => {
  using at = world();
  const writer = at.write(`workspace.legacy-${process.pid}-${crypto.randomUUID()}`, "");
  at.queue(1, "task", addTask("Written offline"));
  valueOf(bookkeeping.rememberClone(at.hub, { commonDir: at.clone("waits"), mainDir: join(at.root, "waits") }));
  const waits = at.tree.write("waits/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  expect(await at.move()).toEqual([expect.stringMatching(/^Claims and unsent changes of the older version can't be moved to the hub yet: a command of an older version is still writing here .* The next command tries again\.$/)]);
  expect(await at.move({ name: "waits" })).toEqual([]);
  expect([at.waiting(), at.asked]).toEqual([[], []]);
  fs.rmSync(writer);
  expect(await at.move()).toEqual([]);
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
