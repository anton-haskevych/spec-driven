import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { executionDeps } from "../commands/crew/runtime";
import { finishCommand } from "../commands/finish";
import { claimsOf } from "../claims/claim-store";
import { bookkeeping, change } from "../hub/change";
import { openHub, type Hub } from "../hub/open";
import { noteWaiting, unsentChanges } from "../record/unsent";
import { stepTo, storeStep } from "../record/confirmed";
import type { SenderStart } from "../record/sending-turn";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT, RECORD_TRACKING_REF } from "../record/layout";
import { closingsOf } from "../sessions/closings";
import { workHere } from "../sessions/phase-folders";
import { putClaim } from "./claims-in-hub";
import { phaseDeps } from "./command-deps";
import { claim } from "./factories";
import { fakeRecord, historyOf, seedRecord } from "./fake-record";
import { event, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { HELD_COMMITS } from "../publish/held-commits";
import { ADDED_LINES } from "../sync/added-lines";
import { ON_ORIGIN, UNCOMMITTED } from "../workspaces/changes";
import { gitStub, STUB_ORIGIN } from "./stub-runner";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

// `finish` where origin never answers. Git answers only what it knows without the network, and any other question throws, so
// a look at origin or a wait for it fails the test.

const SESSION = "ab12cd34-0000-4000-8000-000000000000", BRANCH = "feat/alpha", HEAD = "a".repeat(40), TIP = "b".repeat(40);
const NOTE = { by: SESSION, at: "2026-12-24T10:00:00Z", note: "Go on with two" };
const PHASES = [phaseDoc({ id: "1", handoff: NOTE, tasks: [task({ id: "1.1" }), task({ id: "1.2" })] })];
const ON = { spec: "alpha", phase: "1" }, NOW = Date.now();
let tree: Tree, folder: string, hub: Hub, project: string;
beforeEach(() => {
  tree = createTree();
  withSettings(tree);
  joinedFiles(tree, PHASES);
  mkdirSync(join(tree.root, ".git"));
  folder = realpathSync(tree.root);
  hub = valueOf(openHub());
  const commonDir = join(tree.root, ".git"), record = fakeRecord();
  project = valueOf(bookkeeping.rememberClone(hub, { commonDir, mainDir: tree.root, origin: STUB_ORIGIN }));
  const tip = seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", PHASES, { status: "active", layout: RECORD_LAYOUT }) });
  const step = valueOf(stepTo(historyOf(record), project, undefined, tip, true));
  if (typeof step === "string") throw Error(step);
  valueOf(storeStep(hub, project, step));
  bookkeeping.markRead(hub, project, { record: NOW, claims: NOW, main: NOW });
  valueOf(change(hub, (db) => {
    db.run("UPDATE synced SET prs_at = ?, main_name = 'main', main_tip = 'm' WHERE project = ?", [NOW, project]);
    db.run("INSERT INTO branches (project, name, tip) VALUES (?, ?, ?)", [project, BRANCH, TIP]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  putClaim(hub, project, claim({ ...ON, sessionId: SESSION, workspace: folder }), { sha: "c1a1", user: "spec-tests" });
  valueOf(workHere(hub, { project, ...ON, session: SESSION, folder, person: "spec-tests", host: hostname() }));
});
afterEach(() => {
  valueOf(change(hub, (db) => {
    for (const table of ["synced", "branches", "documents", "claims", "unsent", "closings", "phase_folders", "leases"]) db.run(`DELETE FROM ${table}`);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  hub.close();
  tree.cleanup();
});

async function finish({ unpushed = 0, edited = "" } = {}) {
  const started: SenderStart[] = [], tracking = `refs/remotes/origin/${BRANCH}`;
  const log = ["git", "-c", "core.quotePath=false", "-c", "log.showRoot=true", "log", "--format=%x00%H%x00%P%x00%B%x00", "--diff-merges=remerge", ...ADDED_LINES, HEAD, "--not", "--exclude=origin/cloud/*", ...ON_ORIGIN, "--"];
  const runner = gitStub({ commonDir: join(tree.root, ".git"), branch: BRANCH, head: HEAD, answers: [
    [["git", "symbolic-ref", "-q", "HEAD"], { stdout: `refs/heads/${BRANCH}\n` }],
    [["git", "symbolic-ref", "-q", "refs/remotes/origin/HEAD"], { stdout: "refs/remotes/origin/main\n" }],
    [["git", "rev-parse", "--verify", "-q", tracking], { stdout: TIP }],
    [["git", "cat-file", "-e", `${TIP}^{commit}`], {}],
    [["git", "rev-list", "--count", "HEAD", "--not", "refs/remotes/origin/main", TIP, HELD_COMMITS], { stdout: String(unpushed) }],
    [["git", "reflog", "show", "-1", "--date=unix", "--format=%gd", tracking], { stdout: "" }],
    [["git", "symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF], { code: 1 }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF], {}],
    [["git", ...UNCOMMITTED], { stdout: edited }],
    [log, { stdout: `\0${HEAD}\0${TIP}\0work\0` }],
    // Nothing in the folder's commits that main lacks.
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: "m" }],
    [["git", "merge-base", "HEAD", "m"], { stdout: "m" }],
    [["git", "log", "-1", "--format=%H", "--grep=^docs(spec): snapshot", "HEAD"], {}],
    [["git", "diff", "--name-status", "--no-renames", "-z", "m", "HEAD"], {}],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${folder}\nHEAD ${HEAD}\nbranch refs/heads/${BRANCH}\n\n` }],
  ] });
  const deps = { ...phaseDeps({ runner, env: { CLAUDE_CODE_SESSION_ID: SESSION }, now: () => new Date(NOW + 1_000), seams: { startSender: (start: SenderStart) => void started.push(start) } }), asyncRunner: { run: async (argv: readonly string[]) => runner.run(argv) },
    // A real one would outlive the test.
    spawner: () => process.pid };
  return { said: await finishCommand(tree.root, ["alpha"], { deps: { ...executionDeps(), claudeHome: tree.root } }, deps), started };
}

const saveTick = () => valueOf(change(hub, () => ({ ok: true, value: undefined, events: [event("saved", { project })], unsent: [{ project, commonDir: join(tree.root, ".git"), kind: "tick", marker: "m",
  args: { ...ON, task: "1.1", evidence: "x", at: NOTE.at, session: SESSION, tree: "alpha" }, actor: "{}" }] })));
const closings = () => valueOf(closingsOf(hub, project));

test("finish leaves a matching session on another computer alone even with commits still here", async () => {
  putClaim(hub, project, claim({ ...ON, sessionId: SESSION, workspace: folder }), { sha: "abc123", user: "spec-tests", host: "elsewhere" });
  const { said } = await finish({ unpushed: 1 });
  expect(said).toContain("no longer has phase 1 of alpha");
  expect(closings().flatMap(({ phase }) => phase ?? [])).toEqual([]);
  expect(valueOf(claimsOf(hub, project)).map(({ sha }) => sha)).toEqual(["abc123"]);
});

test("it ends at once, keeps the change, starts who sends it and says that it is being sent", async () => {
  saveTick();
  const { said, started } = await finish();
  expect(said).toContain("Yes, you can close. Phase 1 is handed off with 1 of 2 tasks done, and this session's work is saved on this computer and being sent to the remote");
  expect(said).toContain("claim: alpha phase 1 goes back by itself");
  expect(said).not.toMatch(/released|is on the remote|on main/);
  expect(valueOf(unsentChanges(hub, project))).toHaveLength(1);
  expect(closings().map(({ phase }) => phase)).toEqual([ON, undefined]);
  expect(started.map(({ turn }) => turn !== undefined)).toEqual([true]);
  // Run again before anything left, it says the same.
  const again = await finish();
  expect([again.said.split("\n").at(-1), closings().length]).toEqual([said.split("\n").at(-1), 2]);
  expect(again.started.map(({ turn }) => turn), "it waits until nobody else sends").toEqual([undefined]);
});

test("without anything to send it says where the work is, and only the phase is still on its way", async () => {
  const { said } = await finish();
  expect(said).toContain("this session's work is on the remote on feat/alpha");
  expect(closings()).toHaveLength(2);
});

test("a commit that the sender brings to its branch needs no push here, and the phase waits for it", async () => {
  const { said } = await finish({ unpushed: 1 });
  expect(said).toContain("saved on this computer and being sent");
  expect(closings().map(({ head }) => head)).toEqual([HEAD, undefined]);
});

test("a document nobody committed still keeps the session, and nothing is given back", async () => {
  const { said, started } = await finish({ edited: " M docs/specs/alpha/design.md\0" });
  expect(said).toContain("Not yet: alpha's documents aren't committed");
  expect([closings(), started]).toEqual([[], []]);
});

test("a change that could not be sent is named with the reason, and nobody waits for it", async () => {
  saveTick();
  const { id } = valueOf(unsentChanges(hub, project))[0]!;
  valueOf(noteWaiting(hub, [{ id, reason: "origin unreachable" }]));
  const { said } = await finish();
  expect(said).toContain(`Also here: board change #${id} could not be sent yet (origin unreachable). It is saved here and tried again by itself`);
  expect(said).toContain("Yes, you can close.");
});
