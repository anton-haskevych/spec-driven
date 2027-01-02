import { listOrigin } from "./origin-in-hub";
import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { branchProblem } from "../commands/crew/before-start";
import { executionDeps } from "../commands/crew/runtime";
import { run } from "../dispatch";
import { bookkeeping, change } from "../hub/change";
import { openHub, type Hub } from "../hub/open";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { stepTo, storeStep } from "../record/confirmed";
import type { OpenUpkeep } from "../sync/keep-current";
import { FILES_LAYOUT } from "../mainline/committed-files";
import { silenceLine } from "../sync/bring-up-to-date";
import { planSourceOf } from "../plan/read-plans";
import { boardInputs, specFixture } from "./board-factories";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { fakeRecord, historyOf, seedRecord, viewOf } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { gitStub, publishedBranch, STUB_ORIGIN, type CannedRuns } from "./stub-runner";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

// Commands where GitHub never answers. Whatever asks it waits for good, and the test with it.

const NOW = new Date(2026, 11, 29, 14, 0).getTime(), HOUR = 60 * 60_000, SESSION = "ab12cd34-0000-4000-8000-000000000000";
const PHASES = [phaseDoc({ id: "1", tasks: [task({ id: "1.1" }), task({ id: "1.2" })] })];
const MAIN = "a".repeat(40);
const ASKS = /^(?:ls-remote|fetch|push|pull)$/;
let tree: Tree, hub: Hub, project: string, said: string[], asked: string[], looks: string[], waits: number;
let quiet: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  // What a pack shows of a session depends on today.
  setSystemTime(new Date(NOW));
  tree = createTree();
  withSettings(tree);
  joinedFiles(tree, PHASES);
  mkdirSync(join(tree.root, ".git"));
  hub = valueOf(openHub());
  project = valueOf(bookkeeping.rememberClone(hub, { commonDir: join(tree.root, ".git"), mainDir: tree.root, origin: STUB_ORIGIN }));
  said = []; asked = []; looks = []; waits = 0;
  quiet = spyOn(console, "error").mockImplementation((line: string) => void said.push(line));
});
afterEach(() => {
  setSystemTime();
  quiet.mockRestore();
  valueOf(change(hub, (db) => {
    for (const table of ["folders", "remote_refs", "closings", "workers", "events", "synced", "documents", "claims", "unsent_claims", "unsent", "main_documents", "leases", "clones", "projects"]) db.run(`DELETE FROM ${table}`);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  hub.close();
  tree.cleanup();
});

function readAt(at: number): void {
  if (!hub.db.query("SELECT 1 FROM documents WHERE project = ?").get(project)) storeBoard();
  valueOf(bookkeeping.markRead(hub, project, { record: at, claims: at, main: at }));
  valueOf(bookkeeping.markTried(hub, project, at));
  listed({}, at);
}

function knowMain(files: Map<string, string>): void {
  valueOf(change(hub, (db) => (db.run("UPDATE synced SET main_name = 'main', main_tip = ? WHERE project = ?", [MAIN, project]), { ok: true, value: undefined, events: "bookkeeping" })));
  valueOf(bookkeeping.keepMainDocuments(hub, project, { was: null, tip: MAIN, layout: FILES_LAYOUT, files }));
}

const listed = (refs: Record<string, string>, at: number) => listOrigin(hub, project, refs, at);

function storeBoard(): void {
  const record = fakeRecord(), tip = seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", PHASES, { status: "active", layout: RECORD_LAYOUT }) });
  const step = valueOf(stepTo(historyOf(record), project, undefined, tip, true));
  if (typeof step === "string") throw Error(step);
  valueOf(storeStep(hub, project, step));
}

// The other commands of this clone that Git answers without a network. Whatever is not listed fails, as in a new clone.
function command(now = NOW, answers = false, more: CannedRuns = []) {
  const known = (argv: readonly string[]) => {
    try { return git.run(argv); } catch { return { code: 1, stdout: "", stderr: "unknown here" }; }
  };
  const git = gitStub({ commonDir: join(tree.root, ".git"), answers: [[["git", "rev-parse", "--show-toplevel"], { stdout: tree.root }], ...more] });
  const never = new Promise<never>(() => {});
  const upkeep: OpenUpkeep = () => ({ ok: true, value: { hub, project, news: () => 0, close() {}, freshness: () => ({ ok: false, reason: "unused" }), settle: async () => {}, current: async () => {},
    refresh: async () => { waits++; if (!answers) return never; readAt(now); return true; } } });
  const deps = { ...executionDeps(), upkeep, claudeHome: tree.root, env: { CLAUDE_CODE_SESSION_ID: SESSION }, now: () => new Date(now), startLook: (dir: string) => void looks.push(dir),
    runner: { run(argv: readonly string[]) {
      if (argv[0] === "gh" || argv.some((word) => ASKS.test(word))) asked.push(argv.join(" "));
      return known(argv);
    } },
    asyncRunner: { run: async () => never } };
  return (...words: string[]) => run(words, tree.root, { deps });
}

test("whoever shows or saves gets the last known board at once, and one look starts behind it", async () => {
  readAt(NOW - 3 * HOUR);
  const ask = command();
  expect(await ask("plan", "show", "alpha")).toContain("1 Phase 1 · 2 open");
  expect(await ask("phase", "tick", "alpha", "1", "1.1", "--evidence", "seen")).toContain("1.1 done");
  const pack = await ask("context", "status", "alpha");
  expect(pack).toContain("WIP (1/2)");
  expect(pack).not.toMatch(/cached|offline|\bago\b|\bold\b|unreachable|hasn't answered/);
  expect({ looks, waits, said, asked }).toEqual({ looks: [tree.root], waits: 0, said: [], asked: [] });
});

test("a new plan and a session's document are saved at once, and everybody here sees them", async () => {
  readAt(NOW - HOUR);
  knowMain(new Map([["docs/specs/beta/CLAUDE.md", "# Beta"]]));
  const { dir } = tree.spec("beta", { "CLAUDE.md": "# Beta", "ledger/INDEX.md": "# Ledger", "phases/phase-1.md": "# Build" });
  const draft = tree.write("draft.json", JSON.stringify({ phases: [{ id: "1", file: "phases/phase-1.md", title: "Build", work: "code", needs: [], pr: "A", tasks: ["Write it"] }] }));
  const ask = command(NOW, false, [[["git", "rev-parse", "--show-prefix"], {}], [["git", "rev-parse", "HEAD"], { stdout: MAIN }], [["git", "cat-file", "-e", MAIN + "^{commit}"], {}],
    [["git", "diff", "--quiet", `${MAIN}...${MAIN}`, "--", dir], {}]]);
  expect(await ask("session", "register", "create", "beta")).toContain("session: create beta registered");
  expect(await ask("plan", "apply", "beta", "--file", draft)).toContain("plan: beta is on the board (1 phase, 1 task) · progress.md written · saved here, not sent yet");
  expect(await ask("plan", "show", "beta")).toContain("1 Build · 1 open");
  // As after a crash between the two.
  unlinkSync(join(dir, "progress.md"));
  expect(await ask("plan", "apply", "beta", "--file", draft)).toContain("progress.md written");
  expect(hub.db.query("SELECT kind FROM unsent ORDER BY id").all()).toEqual([{ kind: "session" }, { kind: "newPlan" }]);
  const pack = await ask("context", "status", "beta");
  expect(pack).toContain("Session: create by");
  expect(pack).toContain("doctor: clean");
  expect(await ask("session", "end")).toContain("ends by itself");
  expect({ waits, asked }).toEqual({ waits: 0, asked: [] });
});

test("whoever registers in the main folder goes by the main that is known, and asks when nobody looked for a while", async () => {
  const register = async (looked: number) => {
    readAt(looked);
    asked = [];
    await command(NOW, false, [[["git", "symbolic-ref", "--short", "-q", "HEAD"], { stdout: "main" }], ...publishedBranch("main", MAIN)])("session", "register", "prep", "beta");
    return asked.map((argv) => argv.split(" ")[1]);
  };
  expect(await register(NOW - HOUR)).toEqual(["ls-remote", "fetch"]);
  expect(await register(NOW - 60_000)).toEqual([]);
});

test("a board that was just read starts no look", async () => {
  readAt(NOW - 5_000);
  await command()("plan", "show", "alpha");
  expect(looks).toEqual([]);
});

test("a folder whose turn has come is reason enough for a look, also while somebody who waits keeps the board young", async () => {
  const folder = (checkedAt: number) => valueOf(bookkeeping.rememberFolders(hub, join(tree.root, ".git"), checkedAt, [{ path: "/w/1", head: MAIN, main: MAIN, mergeBase: MAIN, committed: "[]", edited: "[]", editedSpecs: "[]", checkedAt, busy: 0, unreadAt: null, unreadWhy: null }], []));
  readAt(NOW - 5_000);
  folder(NOW - 50_000);
  await command()("plan", "show", "alpha");
  expect(looks).toEqual([]);
  readAt(NOW + 10_000);
  await command(NOW + 15_000)("plan", "show", "alpha");
  await command(NOW + 16_000)("plan", "show", "alpha");
  expect({ looks, waits }).toEqual({ looks: [tree.root], waits: 0 });
});

test("the first command of a project waits once, because there is nothing to show", async () => {
  expect(await command(NOW, true)("plan", "show", "alpha")).toContain("1 Phase 1 · 2 open");
  expect(waits).toBe(1);
  await command()("plan", "show", "alpha");
  expect(waits).toBe(1);
});

test("whoever starts or ships something still waits", async () => {
  readAt(NOW - HOUR);
  void command()("launch", "execute", "alpha", "1");
  await Bun.sleep(0);
  expect({ waits, looks }).toEqual({ waits: 1, looks: [] });
});

test("a phase is taken and given back without waiting, also when GitHub was last heard an hour ago", async () => {
  readAt(NOW - HOUR);
  knowMain(new Map([["docs/specs/alpha/CLAUDE.md", "# Alpha"], ["docs/specs/alpha/progress.md", "# Progress"]]));
  const ask = command(NOW, false, [...publishedBranch("main", MAIN), [["git", "rev-parse", "--show-prefix"], {}], [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${tree.root}\nHEAD ${MAIN}\nbranch refs/heads/feat/alpha\n\n` }]]);
  expect(await ask("claim", "take", "alpha", "1")).toBe("claim: took alpha phase 1");
  expect(await ask("claim", "release", "alpha", "1")).toBe("claim: released alpha phase 1");
  expect({ waits, asked }).toEqual({ waits: 0, asked: [] });
});

test("after a look that failed the time of the last answer is told, beside the output and on top of a pack", async () => {
  readAt(NOW - HOUR);
  valueOf(bookkeeping.markTried(hub, project, NOW - 1_000, "fatal: unable to access 'https://github.com/': Could not resolve host"));
  const line = "GitHub hasn't answered since 13:00. This is the last known state. Your own changes are saved here and go out when it's back.";
  expect(await command()("plan", "show", "alpha", "--json")).toStartWith("{");
  expect(said).toEqual([line]);
  expect(await command()("context", "status", "alpha")).toStartWith(line);
});

test("a failure on this computer isn't blamed on GitHub, and another day is named", () => {
  const seen = { record: NOW - 24 * HOUR, claims: NOW };
  expect(silenceLine({ ...seen, problem: { text: "cannot verify board history", since: NOW } }, new Date(NOW))).toBe("The board could not be read again since 12-28 14:00: cannot verify board history. This is the last known state.");
});

test("when a look was started and never said how it went, the next command looks itself", async () => {
  readAt(NOW - HOUR);
  const ask = command();
  await ask("plan", "show", "alpha");
  await ask("plan", "show", "alpha");
  expect({ looks: looks.length, waits }).toEqual({ looks: 1, waits: 0 });
  await command(NOW + 61_000, true)("plan", "show", "alpha");
  expect({ looks: looks.length, waits }).toEqual({ looks: 1, waits: 1 });
});

test("whoever goes on with a phase reads at once who holds it, and that unsaved work of theirs is still on its way", async () => {
  readAt(NOW - HOUR);
  putClaim(hub, project, claim({ spec: "alpha", phase: "1", branch: "feat/alpha", claimedAt: new Date(NOW - 5 * HOUR).toISOString() }), { host: "tmac", user: "Taras", sha: "b".repeat(40) });
  listed({ "refs/heads/feat/alpha": "c".repeat(40), "refs/spec-saved/alpha/1/taras-tmac": "d".repeat(40) }, NOW - HOUR);
  const pack = await command()("context", "execute", "alpha", "1");
  expect(pack).toContain("Taras still holds phase 1 on tmac");
  expect(pack).toContain("Somebody left unsaved work on phase 1, and it is still on its way to this computer.");
  expect(pack).toContain("Newer ones on origin/feat/alpha could not be read (its newest commit is still on its way to this computer)");
  expect({ waits, asked }).toEqual({ waits: 0, asked: [] });
});

test("before a round listed what others left, nobody says that there is nothing", async () => {
  readAt(NOW - HOUR);
  valueOf(change(hub, (db) => (db.run("UPDATE synced SET left_at = NULL"), { ok: true, value: undefined, events: "bookkeeping" })));
  const pack = await command()("context", "execute", "alpha", "1");
  expect(pack).toContain("Whether somebody left unsaved edits was not checked: origin was not asked yet.");
  expect({ looks, asked }).toEqual({ looks: [tree.root], asked: [] });
});

test("a round of an older version doesn't list what others left, so the board is young and a look starts all the same", async () => {
  readAt(NOW - 5_000);
  listed({}, NOW - HOUR);
  await command()("plan", "show", "alpha");
  expect(looks).toEqual([tree.root]);
});

test("a preview names the branches in the way of a start as a round listed them, and says when none did", async () => {
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", [phaseDoc({ id: "1", pr: "A" })], { layout: RECORD_LAYOUT })) });
  const git = gitStub({ commonDir: join(tree.root, ".git"), answers: [[["git", "for-each-ref", "--format=%(refname:short)", "refs/heads/"], { stdout: "main\n" }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${tree.root}\nHEAD ${MAIN}\nbranch refs/heads/main\n` }], [["git", "cat-file", "-e", "c".repeat(40) + "^{commit}"], { code: 1 }]] });
  const problem = () => branchProblem(tree.root, "alpha", boardInputs([specFixture("alpha")], { plans, prs: { ok: true, value: [] } }), { runner: git }, []);
  expect(await problem()).toBe("origin's branches were not listed yet");
  listed({ "refs/heads/feat/alpha-pr-z": MAIN, "refs/heads/feat/alphabet-pr-a": MAIN }, NOW - HOUR);
  expect(await problem()).toBe("feat/alpha-pr-z already exists (origin); remove or merge it first");
  listed({ "refs/heads/feat/alpha": "c".repeat(40) }, NOW);
  expect(await problem()).toBe("Unverified work on origin/feat/alpha");
});
