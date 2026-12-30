import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { resumeStarts } from "../commands/resume-starts";
import { launchCommand } from "../commands/launch";
import { leadBack } from "../commands/crew/lead-back";
import { crewStore } from "../crew/crew-store";
import type { ProjectCrews } from "../crew/project-crews";
import type { CrewRun } from "../crew/rules/crews";
import { run } from "../dispatch";
import { jobsIn, documentNotice } from "../publish/doc-queue";
import { deliverDocuments } from "../publish/delivery";
import { wakeDocuments } from "../sync/start-documents";
import { documents } from "./document-runner";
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
import { gitStub, stubRunner, STUB_ORIGIN } from "./stub-runner";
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
  project = valueOf(bookkeeping.rememberClone(hub, { commonDir: join(tree.root, ".git"), mainDir: tree.root, origin: STUB_ORIGIN }));
  seedBoard();
  valueOf(change(hub, (db) => {
    db.run("INSERT INTO branches (project, name, tip) VALUES (?, ?, ?)", [project, BRANCH, TIP]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  putClaim(hub, project, claim({ ...ON, sessionId: SESSION, workspace: folder }), { sha: "c1a1", user: "spec-tests" });
  valueOf(workHere(hub, { project, ...ON, session: SESSION, folder, person: "spec-tests", host: hostname() }));
});
// The crew of the whole board, led by this session.
function boardCrew(state: CrewRun["state"]): ProjectCrews {
  const crews = { hub, project, commonDir: join(tree.root, ".git"), store: crewStore(hub, () => NOW) };
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [{ id: "r1", project, commonDir: crews.commonDir, overseer: SESSION, runner: "anton", workers: 1, babysitters: 1, startedAt: 1, state }] } })));
  return crews;
}
function seedBoard(phases = PHASES, fields: Parameters<typeof joinedDocs>[2] = {}) {
  const record = fakeRecord();
  const tip = seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { status: "active", layout: RECORD_LAYOUT, ...fields }) });
  const step = valueOf(stepTo(historyOf(record), project, undefined, tip, true));
  if (typeof step === "string") throw Error(step);
  valueOf(storeStep(hub, project, step));
  bookkeeping.markRead(hub, project, { record: NOW, claims: NOW, main: NOW });
  valueOf(change(hub, (db) => ({ ok: true, value: db.run("UPDATE synced SET prs_at = ?, main_name = 'main', main_tip = 'm' WHERE project = ?", [NOW, project]), events: "bookkeeping" })));
}
afterEach(() => {
  valueOf(change(hub, (db) => {
    for (const table of ["runs", "document_saves", "document_starts", "doc_receipts", "publications", "synced", "branches", "documents", "claims", "unsent", "closings", "phase_folders", "leases"]) db.run(`DELETE FROM ${table}`);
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
    // Its specs come from the folder.
    [["git", "cat-file", "-e", "m^{commit}"], { code: 1 }],
    [["git", "rev-parse", "--show-prefix"], { code: 1 }],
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

test.each(["publish-docs", "finish"])("%s saves named main documents offline and protects their inputs", async first => {
  const { runner, network, refs, delivery, pushes, reconnect } = documents(folder, HEAD, TIP);
  valueOf(change(hub, db => ({ ok: true, value: db.run("UPDATE synced SET main_at=1, prs_at=NULL"), events: "bookkeeping" })));
  const deps = { ...executionDeps(), runner, env: { CLAUDE_CODE_SESSION_ID: SESSION }, claudeHome: tree.root,
    asyncRunner: { run: async (argv: readonly string[]) => runner.run(argv) } };
  const ask = (command: string) => run([command, "alpha"], tree.root, { deps });
  const said = await ask(first);
  expect(network).toEqual([]);
  expect(said).toContain("saved on this computer");
  expect([...refs.values()]).toContain(HEAD);
  expect(await ask("close-check")).toContain("Yes, you can close.");
  if (first !== "finish") expect(await ask("finish")).toContain("being sent");
  expect(closings().map(c => c.phase)).toEqual([ON, undefined]);
  expect(network).toEqual([]);
  const wakes: string[] = [];
  wakeDocuments(project, next => wakes.push(next));
  expect(wakes).toEqual([project]);
  if (first === "finish") {
    refs.clear();
    expect(await ask("close-check")).toContain("Not yet");
    return;
  }
  expect(deliverDocuments(hub, project, delivery), JSON.stringify(hub.db.query("SELECT reason FROM document_saves").all())).toBeTrue();
  expect(pushes).toEqual([HEAD + ":refs/heads/main"]);
  expect(closings()[0]?.saves).toHaveLength(1);
  expect(hub.db.query("SELECT cleanup FROM document_saves").get()).toEqual({cleanup:"tidy"});
  expect(hub.db.query("SELECT * FROM document_starts").all()).toEqual([]);
  reconnect();
  wakeDocuments(project, next => deliverDocuments(hub, next, delivery));
  expect(pushes).toHaveLength(1);
  expect(hub.db.query("SELECT source, landed FROM doc_receipts").all()).toEqual([{source:HEAD, landed:HEAD}]);
  expect(refs.size).toBe(0);
});

test("a requested Codex start follows publication once even when the first answer is lost", async () => {
  const { runner, delivery, pushes, reconnect } = documents(folder, HEAD, TIP);
  const env = { CODEX_THREAD_ID: "019c0000-0000-7000-8000-00000000000a" };
  let issues = 0, finds = 0;
  const deps = { ...executionDeps(), runner, env };
  deps.hosts = { ...deps.hosts, codex: { ...deps.hosts.codex,
    async start({cwd,title}, gate) {
      const problem = await gate({cwd,title,thread:{id:"thread",digest:"first"}}, () => { issues++; });
      return problem ? {kind:"not-started", reason:problem} : {kind:"uncertain", reason:"lost reply"};
    },
    async find(identity) {
      expect(identity.thread?.id).toBe("thread");
      return ++finds === 1 ? {kind:"unknown",reason:"offline"} : {kind:"found",worker:{id:"codex-thread"}};
    },
  }};
  expect(await run(["publish-docs","alpha"],tree.root,{deps})).toContain("saved on this computer");
  const place = async () => ({ok:true as const,value:{kind:"found" as const,path:folder,branch:"feat/alpha"}});
  const answer = await launchCommand(folder, ["execute","alpha","1"], {runner:stubRunner([]),place,env,codex:deps.hosts.codex,project});
  expect(issues).toBe(0);
  expect(answer).toContain("waiting for publication");
  deliverDocuments(hub,project,delivery);
  reconnect();
  deliverDocuments(hub,project,delivery);
  expect(pushes).toHaveLength(1);
  const stale = ["git","--literal-pathspecs","diff","--quiet",HEAD,"HEAD","--","docs/specs/alpha/"];
  const status = ["git","--literal-pathspecs","status","--porcelain","-z","--","docs/specs/alpha/"];
  const resume = (code:number) => resumeStarts(hub,project,{...deps,place,env:{CLAUDE_CODE_SESSION_ID:"other"},
    runner:stubRunner([[stale,{code}],[status,{}]])});
  await resume(1);
  expect(issues).toBe(0);
  await resume(0);
  expect([issues,finds]).toEqual([1,1]);
  expect(await resume(0)).toBeFalse();
  expect([issues,finds]).toEqual([1,2]);
});

test("a start that waited opens nothing once its session leads the crew of that phase, also not after that crew ended", async () => {
  const { runner, delivery, reconnect } = documents(folder, HEAD, TIP);
  const env = { CLAUDE_CODE_SESSION_ID: SESSION };
  const deps = { ...executionDeps(), runner, env, liveSessions: () => ({ ok: true as const, value: [] }) };
  const asked: string[] = [];
  const place = async (spec: string, phase: string) => { asked.push(`${spec} ${phase}`); return { ok: false as const, reason: "looked for a folder" }; };
  await run(["publish-docs", "alpha"], tree.root, { deps });
  expect(await launchCommand(folder, ["execute", "alpha", "1"], { runner: stubRunner([]), place, env, project })).toContain("waiting for publication");
  deliverDocuments(hub, project, delivery);
  reconnect();
  deliverDocuments(hub, project, delivery);
  const crews = boardCrew("running");
  expect(await resumeStarts(hub, project, { ...deps, place }, crews)).toBeFalse();
  boardCrew("finished");
  expect(await resumeStarts(hub, project, { ...deps, place }, crews)).toBeFalse();
  expect(asked).toEqual([]);
});

test("the overseer of the whole board opens a phase of a spec with a shared branch, which its crew leaves alone", () => {
  const { runner } = documents(folder, HEAD, TIP);
  const crews = boardCrew("running");
  const asks = () => leadBack(crews, folder, { runner, env: { CLAUDE_CODE_SESSION_ID: SESSION }, now: () => new Date(NOW) }, "alpha", "1");
  expect(asks()).toContain("Next: crew launch execute alpha 1");
  valueOf(change(hub, (db) => ({ ok: true, value: db.run("DELETE FROM synced"), events: "bookkeeping" })));
  seedBoard(PHASES.map((phase) => ({ ...phase, pr: "A" })), { specBranch: { cutFrom: HEAD, shipAlone: [] } });
  expect(asks()).toBeUndefined();
});

test("an author who picks review right after writing gets one reviewer, at once or after publication, with the guidance intact", async () => {
  const { runner, delivery, reconnect } = documents(folder, HEAD, TIP);
  const env = { CODEX_THREAD_ID: "019c0000-0000-7000-8000-00000000000a" };
  const prompts: string[] = [];
  let lookup: "silent" | "found" = "silent";
  const deps = { ...executionDeps(), runner, env };
  deps.hosts = { ...deps.hosts, codex: { ...deps.hosts.codex,
    async start({ cwd, title, prompt }, gate) {
      const problem = await gate({ cwd, title, thread: { id: "thread", digest: "first" } }, () => { prompts.push(prompt); });
      return problem ? { kind: "not-started", reason: problem } : { kind: "uncertain", reason: "lost reply" };
    },
    find: async () => lookup === "found" ? { kind: "found", worker: { id: "codex-thread" } } : { kind: "unknown", reason: "offline" },
  } };
  const place = async () => { throw Error("a review needs no tree of its own"); };
  const checkout = (differs: number) => stubRunner([
    [["git", "--literal-pathspecs", "diff", "--quiet", HEAD, "HEAD", "--", "docs/specs/alpha/"], { code: differs }],
    [["git", "--literal-pathspecs", "status", "--porcelain", "-z", "--", "docs/specs/alpha/"], {}]]);
  const guidance = "- Check Sam's $HOME", context = "- The layout's agreed.";
  const review = (differs: number, from: Record<string, string> = env, words = ["--prompt=" + guidance, "--context=" + context]) =>
    launchCommand(folder, ["review", "alpha", ...words], { runner: checkout(differs), place, env: from, codex: deps.hosts.codex, project });
  await run(["publish-docs", "alpha"], tree.root, { deps });

  expect(await review(0, { CLAUDE_CODE_SESSION_ID: SESSION }, [])).toEndWith("'/spec-driven:spec review alpha'");
  expect(await review(0)).toContain("isn't confirmed. Look at codex://threads/thread");
  expect(prompts).toHaveLength(1);

  prompts.length = 0;
  for (let ask = 0; ask < 2; ask++) expect(await review(1)).toContain("waiting for publication");
  deliverDocuments(hub, project, delivery);
  const resume = () => resumeStarts(hub, project, { ...deps, place, runner: checkout(0) });
  await resume();
  expect(prompts).toEqual([]);
  reconnect();
  deliverDocuments(hub, project, delivery);
  expect(await resume()).toBeTrue();
  lookup = "found";
  expect(await resume()).toBeFalse();
  expect(prompts).toEqual([expect.stringContaining("Request: review alpha\nLead this independent review here.")]);
  expect(prompts[0]).toEndWith(`User guidance:\n${guidance}\nAuthor context:\n${context}`);
});

test("a revert before delivery still follows its predecessor, past another plan on hold", async () => {
  const {runner, reverted, revert, path, delivery, reconnect, pushes, contents} = documents(folder,HEAD,TIP);
  const save = (git: typeof runner) => run(["publish-docs","alpha"],tree.root,{deps:{...executionDeps(),runner:git,env:{CLAUDE_CODE_SESSION_ID:SESSION}}});
  expect(await save(runner)).toContain("saved on this computer");
  expect(await save(reverted)).toContain("saved on this computer");
  const [first,second] = jobsIn(hub.db, project);
  expect(second?.capture).toMatchObject({source:revert, paths:[path], bases:{[path]:HEAD}});
  const other = { ...first!.capture, paths:["docs/specs/beta/design.md"] };
  valueOf(change(hub,db => ({ok:true,events:"bookkeeping",value:db.run(
    "INSERT INTO document_saves(seq,id,project,common_dir,spec,session,capture,held,reason) VALUES (0,'hold',?,?,'beta','another',?,1,'policy')",
    [project,folder+"/.git",JSON.stringify(other)])})));
  expect(documentNotice(project,"beta").join(" ")).toContain("beta publication held for the author: policy");
  deliverDocuments(hub,project,delivery);
  expect(pushes).toEqual([HEAD + ":refs/heads/main"]);
  reconnect();
  deliverDocuments(hub,project,delivery);
  expect(contents()).toBe(TIP);
  expect(pushes).toHaveLength(2);
  expect(hub.db.query("SELECT landed FROM document_saves WHERE id=?").get(first!.id)).toEqual({landed:HEAD});
});

const saveTick = () => valueOf(change(hub, () => ({ ok: true, value: undefined, events: [event("saved", { project })], unsent: [{ project, commonDir: join(tree.root, ".git"), kind: "tick", marker: "m",
  args: { ...ON, task: "1.1", evidence: HEAD + " on origin/" + BRANCH, at: NOTE.at, session: SESSION, tree: "alpha" }, actor: "{}" }] })));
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
