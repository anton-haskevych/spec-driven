import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { claimOriginKey } from "../claims/managed-store";
import { CLAIM_REFS } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { inviteManagedReview, type ManagedReviewAuthority, type ManagedReviewAuthor, type ReviewPublication } from "../runtime/codex/managed-review";
import { runReviewBridge } from "../runtime/codex/review-bridge";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { holder, observations } from "./claims-managed-fixture";
import type { ActiveClaudeCapture } from "../runtime/claude/active-capture";
import { messages } from "./claude-sdk-fixture";
import { marker } from "./installed-file-proof-catalogs";
import { reviewApproval, type ReviewStep } from "./managed-review-approval";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, JOINED_STUB, type Tree } from "./tree";

const main = "a".repeat(40);
const record = "b".repeat(40);
const feature = "c".repeat(40);
const revision = "sha256:" + "1".repeat(64);
const files = "docs/specs/alpha/";
const phase = files + "phases/phase-1.md";
let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function fixture(joined = false, branch = "main", sdk = false) {
  const cwd = realpathSync(tree.root);
  const common = join(cwd, ".git");
  const head = branch === "main" ? main : feature;
  const own = { source: CLAUDE_CODE_SOURCE, id: crypto.randomUUID() };
  const home = join(cwd, ".git/fixture-home");
  const file = tree.write(".git/fixture-home/projects/-work/" + own.id + ".jsonl", "");
  const turns = nativeTurns(file, cwd, own.id);
  const publicationTurn = turns.user("Publish the approved plan.");
  turns.final("Published.");
  const reviewTurn = turns.user("Review alpha in a fresh Codex session.", sdk
    ? { entrypoint: "sdk-cli", promptSource: "sdk", turnOrigin: "sdk", rowSource: "local" } : {});
  const observed = observations(cwd, own);
  const docs = joinedDocs("alpha", [phaseDoc({ title: "Joined" })], { planVersion: 7 });
  const view = viewOf(docs, { kind: "at", sha: record });
  const inputs: RuntimeBoardInputs = { ...observed, remoteDocuments: [], thisHost: holder.host,
    base: { ...observed.base, sha: main, fetch: { ok: true, value: undefined } },
    worktrees: observed.worktrees.map(t => ({ ...t, branch, head })),
    snapshot: { sessions: [runtimeSession(own, { cwd, status: "busy" })],
      coverage: [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source, state: "complete" })) },
    plans: joined ? planSourceOf({ kind: "read", live: true, view }) : planSourceOf({ kind: "none" }),
  };
  const base = (sha: string) => ".git/spec-board/base/" + sha + "." + BASE_LAYOUT + "/";
  const settings = "---\ndocs: " + (branch === "main" ? "main" : "branch") + "\nboard:\n  record: on\n---\n";
  tree.write(base(main) + SETTINGS_FILE, settings);
  tree.write(SETTINGS_FILE, settings);
  const documents = {
    [files + "CLAUDE.md"]: "# Alpha",
    [files + "progress.md"]: joined ? JOINED_STUB : "- [ ] Phase 1 — Published → phases/phase-1.md\n",
    [phase]: "## Deliverables\n- [ ] Work\n",
  };
  let blobs = "";
  for (const [path, text] of Object.entries(documents)) {
    tree.write(path, text);
    tree.write(base(head) + path, text);
    const id = createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0" + text).digest("hex");
    blobs += "100644 blob " + id + "\t" + path + "\0";
  }
  const ref = "refs/heads/" + branch;
  const extra = branch === "main" ? [] : [ref];
  const listed = { stdout: "ref: refs/heads/main\tHEAD\n" + main + "\tHEAD"
    + (extra.length ? "\n" + head + "\t" + ref : "") + (joined ? "\n" + record + "\t" + RECORD_REF : "") };
  const url = { stdout: "https://example.test/alpha.git\n" };
  const status = { stdout: "" };
  const runner = gitStub({ commonDir: common, branch, head, answers: [
    [["git", "remote", "get-url", "--all", "origin"], url],
    [["git", "remote", "get-url", "--push", "--all", "origin"], url],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "rev-parse", "--verify", "HEAD"], { stdout: head }],
    [["git", "symbolic-ref", "-q", "HEAD"], { stdout: ref }],
    [["git", "ls-remote", "--refs", "origin", ref], { stdout: head + "\t" + ref + "\n" }],
    [["git", "ls-remote", "--symref", "origin", "HEAD", ...extra, RECORD_REF, CLAIM_REFS + "/*"], listed],
    [["git", "--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--full-tree", head, "--", ...Object.keys(documents)], { stdout: blobs }],
    [["git", "--no-replace-objects", "diff", "--quiet", main, head, "--", SETTINGS_FILE], {}],
    [["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "--cached", "-v", "-z"], { stdout: "H " + phase + "\0" }],
    [["git", "--no-optional-locks", "status", "--porcelain", "--untracked-files=all"], status],
  ] });
  const origin = claimOriginKey(gitAt(cwd, runner));
  if (!origin.ok || !origin.value) throw Error("fixture origin");
  const assets = { revision, version: "2.85.0", root: "/fixture/claude" };
  const codex = { ...assets, root: "/fixture/codex", id: "spec-driven@fixture", enabled: true } as const;
  const author: ManagedReviewAuthor = {
    runner, own, holder, home, generation: "generation",
    caller: { kind: "claude-entry", cwd, common, gitDir: common, assetsAtEntry: assets, scope: "project",
      ref: own, pid: 123, procStart: "fixture", selectionId: "entry" },
    pin: { originKey: origin.value, branch: ref, head, instances: [], codex },
    read: async () => ({ ok: true, value: inputs }), refreshSessions: async () => ({ ok: true, value: inputs.snapshot }),
  };
  const publication: ReviewPublication = {
    cwd, common, branch, head, main, defaultBranch: "main", generation: author.generation, holder,
    author: own, spec: "alpha", originKey: origin.value, recordHead: joined ? record : null,
    plan: joined ? { kind: "joined", version: 7 } : { kind: "files" },
  };
  const decision = structuredClone({
    scope: { shared: true, action: "invite-review", publication,
      reviewer: { kind: "fresh-root", source: LOCAL_CODEX, installation: codex } },
    publicationTurn, reviewTurn, approved: true, unanswered: false,
  } as const);
  const authority: ManagedReviewAuthority = { read: async () => ({ ok: true, value: decision }) };
  const run = () => inviteManagedReview("alpha", authority, async () => author);
  return { run, author, authority, decision, inputs, listed, status, runner, view, turns };
}

test.each([false, true])("approved publication yields only a fresh Codex review invitation (joined %s)", async joined => {
  const { run, runner, decision, author } = fixture(joined);
  const result = await run();
  if (!result.ok) throw Error(result.reason);
  expect(result.value.scope).toEqual(decision.scope);
  expect(result.value.entry.request).toEqual({ mode: "review", name: "alpha" });
  expect(result.value.status).toContain(joined ? "1 — Joined" : "1 — Published");
  expect(runner.calls.some(call => call.includes("push"))).toBeFalse();
  const fail = async () => { throw Error("no native calls"); };
  let attempted = false;
  const local = await runReviewBridge({ ...result.value.entry, legacyProjectDir: author.caller.cwd }, {
    runner, assets: author.pin.codex, env: { CODEX_THREAD_ID: "reviewer" }, now: () => "now", observe: fail, connectReview: fail,
  }, { async capacity() { attempted = true; return 5; }, delegate: fail, verifyCouncil: fail, synthesize: fail, commit: fail });
  expect(local.ok).toBeFalse();
  expect(attempted).toBeFalse();
  expect(existsSync(join(author.caller.common, "spec-driven-pickup.json"))).toBeFalse();
});

test("the default invitation still refuses SDK prompts even with an approval object", async () => {
  const f = fixture(false, "main", true);
  expect((await f.run()).ok).toBeFalse();
});

test("docs on a branch pin the published feature commit", async () => {
  const f = fixture(false, "feat/alpha");
  expect(await f.run()).toMatchObject({ ok: true, value: { scope: { publication: { head: feature, main } } } });
  f.listed.stdout = f.listed.stdout.replace(feature, record);
  expect((await f.run()).ok).toBeFalse();
});

test("name, checkout and publication alone cannot authorize review", async () => {
  const f = fixture();
  f.authority.read = async () => ({ ok: false, reason: "no decision" });
  expect((await f.run()).ok).toBeFalse();
  f.authority.read = async () => ({ ok: true, value: { ...f.decision, reviewTurn: f.decision.publicationTurn } });
  expect((await f.run()).ok).toBeFalse();
  let reads = 0;
  f.authority.read = async () => ++reads === 1 ? { ok: true, value: f.decision } : { ok: false, reason: "withdrawn" };
  expect((await f.run()).ok).toBeFalse();
  expect(reads).toBe(2);
});

test("a later human turn during session refresh invalidates the invitation", async () => {
  const f = fixture();
  f.author.refreshSessions = async () => {
    f.turns.final("Ready.");
    f.turns.user("Wait.");
    return { ok: true, value: f.inputs.snapshot };
  };
  expect((await f.run()).ok).toBeFalse();
});

test("same spec in another project, author, installation or plan version cannot reuse approval", async () => {
  const f = fixture(true);
  const scope = f.decision.scope;
  for (const patch of [{ originKey: "other" }, { author: { source: LOCAL_CODEX, id: f.author.own.id } },
    { common: "/elsewhere" }, { head: feature }, { generation: "older" }, { recordHead: feature },
    { plan: { kind: "files" } as const }, { plan: { kind: "joined", version: 8 } as const }]) {
    const publication = { ...scope.publication, ...patch };
    f.authority.read = async () => ({ ok: true, value: { ...f.decision, scope: { ...scope, publication } } });
    expect((await f.run()).ok).toBeFalse();
  }
  f.author.pin.codex.root = "/different";
  f.authority.read = async () => ({ ok: true, value: f.decision });
  expect((await f.run()).ok).toBeFalse();
});

test("stale, queued and missing joined records cannot fall back to files", async () => {
  const f = fixture(true);
  for (const plans of [planSourceOf({ kind: "read", live: false, view: f.view }),
    planSourceOf({ kind: "read", live: true, view: f.view }, 1), planSourceOf({ kind: "none" })]) {
    f.inputs.plans = plans;
    expect((await f.run()).ok).toBeFalse();
  }
});

test("a moving tip, dirty checkout or altered phase prevents invitation", async () => {
  const f = fixture();
  const refs = f.listed.stdout;
  f.listed.stdout = refs.replace(main, feature);
  expect((await f.run()).ok).toBeFalse();
  f.listed.stdout = refs;
  f.status.stdout = " M file";
  expect((await f.run()).ok).toBeFalse();
  f.status.stdout = "";
  tree.write(phase, "Changed");
  expect((await f.run()).ok).toBeFalse();
});

test("refuse uncertain coverage, a child author or a conflicting claim", async () => {
  const f = fixture();
  const { snapshot } = f.inputs;
  const peer = runtimeSession({ source: LOCAL_CODEX, id: f.author.own.id }, { cwd: f.author.caller.cwd, status: "busy" });
  f.inputs.snapshot = { ...snapshot, sessions: [...snapshot.sessions, peer] };
  expect((await f.run()).ok).toBeFalse();
  f.inputs.snapshot = { ...snapshot, coverage: snapshot.coverage.slice(0, 1) };
  expect((await f.run()).ok).toBeFalse();
  f.inputs.snapshot = { ...snapshot, sessions: [runtimeSession(f.author.own, { cwd: f.author.caller.cwd, status: "busy", parent: f.author.own })] };
  expect((await f.run()).ok).toBeFalse();
  f.inputs.snapshot = snapshot;
  f.inputs.documents = [claimDocument()];
  expect((await f.run()).ok).toBeFalse();
});

function controlledReview(last = "Yes, invite a fresh Codex reviewer") {
  const { author, decision } = fixture(true);
  const { caller, own, pin } = author;
  const { cwd, assetsAtEntry: { root: path, version } } = caller;
  let actor = caller;
  const active: ActiveClaudeCapture = { receipt: caller, async refresh() { return { ok: true, value: actor }; } };
  const scope: Parameters<typeof reviewApproval>[3] = decision.scope;
  const ask = (step: ReviewStep) => reviewApproval(cwd, active, author, scope, step);
  tree.write(".spec-driven-file-proof", marker);
  tree.write("claude-init.json", JSON.stringify({ type: "system", subtype: "init", cwd, session_id: own.id,
    plugins: [{ name: "spec-driven", source: "spec-driven@inline", path, version }] }));
  const file = tree.write(".git/fixture-home/projects/-work/" + own.id + ".jsonl", "");
  const transcript = messages(file, cwd, own.id);
  let request = transcript.user("review alpha");
  for (const [step, action, answer] of [["plan", "accept-plan", "Yes, accept this published plan"], ["invite", "invite-review", last]] as const) {
    const call = transcript.bash("preview " + step);
    const preview = ask(step);
    if (preview.kind !== "question") throw Error("Expected a question");
    call.finish(preview.question);
    const assistant = transcript.final(preview.question);
    const result = { type: "result", session_id: own.id, is_error: false, result: preview.question };
    const reply = transcript.user(answer);
    const grant = { action, approved: true, head: pin.head, request, tool: call.call, assistant, result, reply };
    tree.write("claude-" + action + ".json", JSON.stringify(grant));
    request = reply;
  }
  const confirm = transcript.bash("confirm");
  return { confirm: () => ask("confirm"), scope, author, replace: () => { actor = { ...caller, pid: caller.pid + 1 }; },
    advance() { confirm.finish("done"); transcript.final("Ready"); transcript.user("Wait"); } };
}

test("the SDK witness binds both turns to the same process, publication and reviewer installation", async () => {
  const f = controlledReview();
  const proof = f.confirm();
  if (proof.kind !== "approved") throw Error("missing controlled grant");
  const result = await inviteManagedReview("alpha", proof.decision, async () => f.author, proof.readTurns);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.scope).toEqual(f.scope);
  expect(result.value.publicationTurn).not.toBe(result.value.reviewTurn);
  const changed = structuredClone(f.scope.publication);
  f.scope.publication = { ...changed, recordHead: feature };
  expect(f.confirm).toThrow();
  f.scope.publication = changed;
  f.scope.reviewer.installation.root += "-other";
  expect(f.confirm).toThrow();
  f.replace();
  expect((await proof.decision.read()).ok).toBeFalse();
});

test("grant files cannot override a qualified SDK reply", () => {
  expect(controlledReview("Yes, invite a fresh Codex reviewer after I approve").confirm).toThrow();
});

test.each(["plan", "invitation", "transcript", "marker"])("changing %s withdraws the retained review authority", async change => {
  const f = controlledReview();
  const proof = f.confirm();
  if (proof.kind !== "approved") throw Error("missing controlled grant");
  expect((await proof.decision.read()).ok).toBeTrue();
  if (change === "plan") tree.write("claude-accept-plan.json", "{}");
  if (change === "invitation") tree.write("claude-invite-review.json", "{}");
  if (change === "transcript") f.advance();
  if (change === "marker") tree.write(".spec-driven-file-proof", "withdrawn");
  expect((await proof.decision.read()).ok).toBeFalse();
});
