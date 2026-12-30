import { claim } from "./factories";
import { valueOf } from "./hub-fixture";
import { claimDocumentsHere } from "../claims/on-this-computer";
import { holdInHub } from "./claims-in-hub";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { originStatus, type OriginStatusDeps } from "../commands/origin-status";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { holder, observations, target } from "./claims-managed-fixture";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { claimant, claimDocument } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, JOINED_STUB, type Tree } from "./tree";
import { clearUnsent, saveUnsent } from "./unsent-fixture";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { Liveness } from "../runtime/liveness";
import { withCommits } from "./committed-tree";

const main = "a".repeat(40);
const record = "b".repeat(40);
const feature = "d".repeat(40);
const refs = "ref: refs/heads/main\tHEAD\n" + main + "\tHEAD";
const phase = "docs/specs/alpha/phases/phase-1.md";
let git: ReturnType<typeof withCommits>;
let tree: Tree;
let cwd: string;
let inputs: RuntimeBoardInputs;
let deps: OriginStatusDeps;
let listed: string;
const status = () => originStatus(cwd, target, deps);

function runner(branch = "main", head = main, advertised = head + "\trefs/heads/" + branch) {
  const args = branch === "main" ? [] : ["refs/heads/" + branch];
  const url = { stdout: "https://example.test/alpha.git\n" };
  const { commits } = git;
  git = withCommits(gitStub({ commonDir: join(cwd, ".git"), branch, head, answers: [
    [["git", "remote", "get-url", "--all", "origin"], url],
    [["git", "remote", "get-url", "--push", "--all", "origin"], url],
    [["git", "config", "--get-all", "remote.origin.url"], url],
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "symbolic-ref", "-q", "HEAD"], { stdout: "refs/heads/" + branch }],
    [["git", "ls-remote", "--refs", "origin", "refs/heads/" + branch], { stdout: advertised }],
    [["git", "ls-remote", "--symref", "origin", "HEAD", ...args, RECORD_REF, CLAIM_REFS + "/*"], { stdout: listed }],
  ] }), commits);
  return git.runner;
}

function published(sha: string, progress: string, docs = "main") {
  git.write(sha, "docs/specs/_playbook/settings.md", "---\ndocs: " + docs + "\nboard:\n  record: on\n---\n");
  git.write(sha, "docs/specs/alpha/CLAUDE.md", "# Alpha");
  git.write(sha, "docs/specs/alpha/progress.md", progress);
  git.write(sha, phase, "## Deliverables\n- [x] A\n- [ ] B\n");
}

beforeEach(() => {
  git = withCommits(gitStub({ commonDir: "" }));
  tree = createTree();
  cwd = realpathSync(tree.root);
  const observed = observations(cwd);
  inputs = { ...observed, remoteDocuments: [], thisHost: holder.host,
    base: { ...observed.base, sha: main, fetch: { ok: true, value: undefined } } };
  listed = refs;
  published(main, "- [ ] Phase 1 — Published → phases/phase-1.md\n");
  tree.spec("alpha", { "progress.md": "- [x] Phase 1 — Unsent → phases/phase-1.md\n" });
  deps = { runner: runner(), env: { CODEX_THREAD_ID: claimant.id }, holder, read: async () => ({ ok: true, value: inputs }), judge: async () => new Map() };
});
afterEach(() => tree.cleanup());

test("status uses published files, reports the exact phase and preserves the canonical table", async () => {
  const result = await status();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toContain('<spec-pack spec="alpha" mode="status">');
  expect(result.value).toContain("| Phase | Status | Delivers | Work |");
  expect(result.value).toContain("| 1 — Published | 🟡 WIP (1/2) |");
  expect(result.value).toContain("origin/main");
  expect(result.value).not.toContain("Unsent");
  expect(result.value).not.toContain("Suggested next chunk");
  expect((await originStatus(cwd, { ...target, phase: "2" }, deps)).ok).toBeFalse();
});

test("docs on a branch use its published tip and refuse an unconfirmed tip", async () => {
  const branch = "feat/alpha";
  published(main, "- [ ] Phase 1 — Published → phases/phase-1.md\n", "branch");
  published(feature, "- [x] Phase 1 — Branch → phases/phase-1.md\n", "branch");
  inputs.worktrees = inputs.worktrees.map((tree) => ({ ...tree, head: feature, branch }));
  deps.runner = runner(branch, feature);
  expect((await status()).ok).toBeFalse();
  listed += "\n" + feature + "\trefs/heads/" + branch;
  deps.runner = runner(branch, feature);
  expect(await status()).toMatchObject({ ok: true, value: expect.stringContaining("| 1 — Branch | ✅ done |") });
});

test("a missing published target is conclusive only while the exact feature tip is current", async () => {
  const branch = "feat/alpha";
  const ref = "refs/heads/" + branch;
  published(main, "- [ ] Phase 1 — Main → phases/phase-1.md\n", "branch");
  published(feature, "- [x] Phase 1 — Branch → phases/phase-1.md\n", "branch");
  inputs.worktrees = inputs.worktrees.map((tree) => ({ ...tree, head: feature, branch }));
  const absent = () => originStatus(cwd, { spec: "absent" }, deps);
  const missingPhase = () => originStatus(cwd, { ...target, phase: "2" }, deps);
  listed = refs + "\n" + feature + "\t" + ref;
  deps.runner = runner(branch, feature);
  expect(await absent()).toMatchObject({ ok: false, reason: "no spec named absent" });
  expect(await missingPhase()).toMatchObject({ ok: false, reason: expect.stringContaining("missing or ambiguous") });
  for (const advertised of ["", feature + "\t" + ref + "-other", feature + "\t" + ref + "\n" + main + "\t" + ref]) {
    deps.runner = runner(branch, feature, advertised);
    expect((await status()).ok).toBeFalse();
  }
  listed = refs + "\n" + main + "\t" + ref;
  deps.runner = runner(branch, feature);
  for (const read of [absent, missingPhase, status]) {
    const result = await read();
    if (result.ok) throw Error("accepted a moved tip");
    expect(result.reason).toContain("refresh origin");
  }
});

test("Claude sees live joined tasks even if the files still have older ticks", async () => {
  deps.env = { CLAUDE_CODE_SESSION_ID: claimant.id };
  published(main, JOINED_STUB);
  const docs = joinedDocs("alpha", [phaseDoc({ title: "Live", tasks: [task({ done: true })] })]);
  const view = viewOf(docs, { kind: "at", sha: record });
  inputs.plans = planSourceOf({ kind: "read", live: true, view });
  listed += "\n" + record + "\t" + RECORD_REF;
  deps.runner = runner();
  const result = await status();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toContain("Board: plan v");
  expect(result.value).toContain("| 1 — Live | 🔵 built · awaiting merge |");
  inputs.plans = planSourceOf({ kind: "read", live: false, view });
  expect((await status()).ok).toBeFalse();
  inputs.plans = planSourceOf({ kind: "read", live: true, view }, 1);
  expect((await status()).ok).toBeFalse();
});

test("a frozen file or incomplete record cannot stand in for the shared plan", async () => {
  published(main, JOINED_STUB);
  expect((await status()).ok).toBeFalse();
  const docs = joinedDocs("alpha", [], { phases: ["1"] });
  const view = viewOf(docs, { kind: "at", sha: record });
  inputs.plans = planSourceOf({ kind: "read", live: true, view });
  listed += "\n" + record + "\t" + RECORD_REF;
  deps.runner = runner();
  expect((await status()).ok).toBeFalse();
});

// This session's claim, as the hub has it and as the board read it.
function ownClaim() {
  holdInHub(gitAt(cwd, deps.runner), claim({ phase: "1", sessionId: claimant.id, workspace: cwd }));
  return valueOf(claimDocumentsHere(gitAt(cwd, deps.runner), CLAUDE_CODE_SOURCE));
}

test("a remote takeover with the same native id stays visible, including local recovery", async () => {
  inputs.documents = ownClaim();
  inputs.remoteDocuments = [{ document: claimDocument(), holder: { ...holder, host: "desktop" }, sha: feature }];
  listed += "\n" + feature + "\t" + claimRef("alpha", "1");
  deps.runner = runner();
  const result = await status();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toContain("spec-tests@desktop");
  expect(result.value).toContain("alpha#1");
  expect(result.value).toContain("reconcile");
});

test("a stale base or unchecked origin claims fail closed", async () => {
  expect((await status()).ok).toBeTrue();
  const good = inputs;
  inputs = { ...good, base: { ...good.base, fetch: "local" } };
  expect((await status()).ok).toBeFalse();
  inputs = { ...good, remoteDocuments: undefined };
  expect((await status()).ok).toBeFalse();
});

test("the apps say whether the owner of a claim still runs, and where nobody can say it stays unknown", async () => {
  inputs.documents = ownClaim();
  inputs.snapshot = { sessions: [], coverage: [{ source: CLAUDE_CODE_SOURCE, state: "complete" }] };
  const [document] = inputs.documents;
  const claimLine = async (liveness?: Liveness) => {
    deps.judge = async (claims) => new Map(liveness ? claims.map(({ sessionId }) => [sessionId, liveness]) : []);
    const result = await status();
    if (!result.ok) throw Error(result.reason);
    return result.value.split("\n").find((line) => line.startsWith("Claim:"));
  };
  expect(document?.claim.ref.source).toEqual(CLAUDE_CODE_SOURCE);
  // Claude's own list is complete, so a session it doesn't have is closed. A Codex session may just not see it.
  expect(await claimLine()).toContain("alpha#1 · closed");
  expect(await claimLine({ kind: "unknown", reason: "hidden" })).toContain("alpha#1 · unknown");
  expect(await claimLine({ kind: "running" })).toContain("alpha#1 · live");
});

test("invalid published docs policy cannot silently choose a branch", async () => {
  published(main, "- [ ] Phase 1 — Published → phases/phase-1.md\n", "other");
  expect((await status()).ok).toBeFalse();
});

test("origin-only claims belonging to this session flag recovery without taking them", async () => {
  inputs.remoteDocuments = [{ document: claimDocument({ workspace: cwd, ref: { source: LOCAL_CODEX, id: claimant.id } }), holder, sha: feature }];
  listed += "\n" + feature + "\t" + claimRef("alpha", "1");
  deps.runner = runner();
  expect(await status()).toMatchObject({ ok: true, value: expect.stringContaining("reconcile ownership") });
});

test("late claims, origin movement and queued changes require a refresh", async () => {
  listed = refs.replace(main, feature);
  deps.runner = runner();
  expect((await status()).ok).toBeFalse();
  listed = refs;
  deps.runner = runner();
  const late = ownClaim();
  expect((await status()).ok).toBeFalse();
  inputs.documents = late;
  expect((await status()).ok).toBeTrue();
  // Unlike the rest here it has a hub.
  const plain = runner(), withHub: Runner = { run: (argv, options) => argv.join(" ") === "git remote get-url origin" ? { code: 0, stdout: "https://example.test/alpha.git\n", stderr: "" } : plain.run(argv, options) };
  const git = gitAt(cwd, withHub);
  deps.runner = withHub;
  inputs.documents = [];
  saveUnsent(git, { command: "field", args: { spec: "alpha" } });
  try { expect(await status()).toMatchObject({ ok: false, reason: expect.stringContaining("board change #") }); } finally { clearUnsent(git); }
});

test("published status retains its claim judge even when a Codex thread is loaded", async () => {
  const id = "0f523e63-82dd-41d2-bcd0-6be322900207";
  const git = gitAt(cwd, deps.runner);
  holdInHub(git, claim({ sessionId: "codex-" + id, workspace: cwd }));
  inputs.documents = valueOf(claimDocumentsHere(git, CLAUDE_CODE_SOURCE));
  inputs.snapshot = observations(cwd, { source: LOCAL_CODEX, id }).snapshot;
  deps.judge = async claims => new Map(claims.map(c => [c.sessionId, { kind: "unknown", reason: "turn unread" }]));
  const result = await status();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toMatch(/Claim: alpha#1 · unknown .*\(codex\)/);
});
