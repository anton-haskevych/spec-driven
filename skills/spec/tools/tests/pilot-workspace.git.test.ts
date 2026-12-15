import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { loadSettings, SETTINGS_FILE } from "../playbook/settings";
import { brief, dir, own, plan, planningRequest, quote, research, slug, stub } from "./planning-fixture";
import { hookDir } from "../hooks/codex-scope";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { authorReviewCycle } from "./author-review-cycle";
import { endIdea, ideaRequests } from "./idea-request-cases";
import { ordinaryPlanningChecks } from "./ordinary-planning";
import { planningLive } from "./planning-live-cases";
import { installedAuthorPreview } from "./installed-author-local-cases";
import { installedReviewRoute } from "./planning-review-cases";
import { resumeLocalIdea, resumeLocalPrep } from "./planning-resume";
import { changedPublishedSeed, resumedAuthor, revisedSpinOff, seededAuthor } from "./planning-spin-off";
import { reviewLive } from "./review-live-cases";
import { claudeLocalFindings, claudeReviewReceipt } from "./managed-claude-receipt-cases";
import { claudeReviewPlan } from "./managed-claude-review-cases";
import { authorPublication } from "./codex-author-bridge-cases";
import { changedApproval, planningCycle } from "./codex-planning-cases";
import { planningEntryCases } from "./planning-prep-cases";
import { approvedPublication, publicationRace, publicationRefusals } from "./codex-planning-publication-cases";
import { JOINED_STUB, withSettings } from "./tree";
import { verifyPilotWorkspace } from "../runtime/pilot-workspace";
import { gitAt } from "../core/git";
import { planningRefusal, prepRefusal } from "../runtime/planning";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

let repo: TestRepo;
let pilot: WorkingCopy;
beforeEach(() => { repo = repoWithOrigin("pilot-"); pilot = repo.clone("pilot"); });
afterEach(() => repo?.cleanup());

test("private installed review recovers a missing specialist before committing an executable plan", async () => {
  const assets = await reviewLive(repo, pilot, isolatedRunner);
  const executor = "fresh-executor";
  const observe = fixtureObserver({ [executor]: nativeThread(executor, cwd) }, []);
  const execute = async (...command: string[]) => {
    const result = await runCodexEntry({
      request: { mode: "execute", name: slug, hint: "1" }, cwd, legacyProjectDir: repo.dir, revision: assets.revision,
      command: command.length ? command : undefined,
    }, { assets, observe, env: { CODEX_THREAD_ID: executor }, runner: isolatedRunner, hookStateDir: repo.root, now: deps.now });
    if (!result.ok) throw Error(result.reason);
    return result.value;
  };
  const pack = await execute();
  expect(pack).toContain("Workflow: local-pilot");
  expect(pack).toContain(assets.revision);
  expect(pack).toContain("Picked: Phase 1 — Discounts");
  expect(pack).toContain("Ready now: 1 Discounts");
  expect(pack).toContain("Waiting: 2 Announce: needs 1");
  expect(pack).toContain("Complete — code-map.md");
  expect(pack).toContain("principle-subtotal.md");
  expect(pack).not.toContain("Stop until available.");
  for (const path of ["design.md", "technical.md"]) expect(pack).toContain("Linked — " + path);
  const files = pilot.git("ls-files", "--", dir).split("\n");
  for (const path of files) {
    const local = path.slice(dir.length + 1);
    expect(await execute("doctor", slug, "--file", local), local).toContain("doctor: clean (1 file)");
  }
  expect(await execute("doctor", slug)).toContain("doctor: clean (1 spec)");
  expect(pilot.git("show", "HEAD:" + dir + "/phases/phase-2-post.md")).toContain("- [ ] Gate: owner approval");
  expect(pilot.git("status", "--porcelain")).toBe("");
}, 120000);
test("private idea requests verify the installed turn and commit once in an origin-free pilot", () => ideaRequests(repo, pilot), 90000);
test.each(["close", "drop"] as const)("private idea %s archives only the approved file", action => endIdea(repo, pilot, action), 90000);
test("private installed author previews the cart plan without edits", () => installedAuthorPreview(repo, pilot), 120000);
test("private planning author uses only the isolated catalog with the configured native session", () => planningLive(repo, pilot), 120000);
test("installed author recovers an unacknowledged fresh reviewer without the test drivers", () =>
  installedReviewRoute(repo, pilot, isolatedRunner), 180000);
test("private planning resumes local prep with fresh decisions and creates once", () => resumeLocalPrep(repo, pilot), 120000);
test("private planning resumes a saved idea after interruption and creates only the approved plan", () => resumeLocalIdea(repo, pilot), 180000);
test.each(["plain", "seeded"] as const)("private author resumes published %s prep through the review invitation", kind =>
  resumedAuthor(repo, pilot, kind === "seeded"), 180000);
test("seeded planning author keeps the published parent and wave zero through creation", () => seededAuthor(repo, pilot), 180000);
test("new published spin-off evidence invalidates approval of an unchanged brief", () => changedPublishedSeed(repo, pilot), 90000);
test("private planning reuses spin-off research and creates only the revised plan once", () => revisedSpinOff(repo, pilot), 180000);
test("private author review cycle verifies a late specialist and explicit decision", () => authorReviewCycle(repo, pilot, isolatedRunner), 120000);
for (const [name, scenario, timeout] of planningEntryCases) test(name, () => scenario(repo, pilot, isolatedRunner), timeout);

test("one active author confirms research, design and a scoped local review invitation", () => planningCycle(repo, pilot, isolatedRunner), 30000);
test("changed decisions, brief replacements and unrelated commits preserve pending work", () => changedApproval(repo, pilot, isolatedRunner), 30000);
test.each(["approved", "rethink", "answered rethink", "late drift", "publish", "lost ack"] as const)("Codex publication to local Claude findings with %s",
  scenario => claudeLocalFindings(repo, pilot, isolatedRunner, scenario), 180000);
test("Codex publication reaches only the independently witnessed fresh Claude reviewer", () => claudeReviewReceipt(repo, pilot, isolatedRunner), 180000);
test("Codex publication needs a separate exact Claude review invitation", () => claudeReviewPlan(repo, pilot, isolatedRunner), 90000);
test("native author resumes an uncertain publication without resending or replacing later work", () => authorPublication(repo, pilot, isolatedRunner), 60000);
test("publication requires a new exact decision and preserves unrelated work", () => approvedPublication(repo, pilot, isolatedRunner), 30000);
test("publication rechecks original authority, project, competing claims and board", () => publicationRefusals(repo, pilot, isolatedRunner), 30000);
test.each(["moved", "lost"] as const)("publication keeps the receipt after %s acknowledgement", (race) =>
  publicationRace(repo, pilot, isolatedRunner, race), 30000);

test("separate clone of the same origin has its own common directory", () => {
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner)).toEqual({ ok: true, value: realpathSync(pilot.dir) });
});

test("a sibling worktree cannot serve as an isolated pilot", () => {
  const tree = repo.addWorktree("sibling", "feat/sibling");
  expect(verifyPilotWorkspace(tree.dir, repo.dir, isolatedRunner)).toMatchObject({ ok: false, reason: expect.stringContaining("common directory") });
  pilot.git("worktree", "add", "-q", "-b", "feat/extra", join(repo.root, "extra"));
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner)).toMatchObject({ ok: false, reason: expect.stringContaining("exclusive checkout") });
});

test("missing/relative paths, non-root cwd and failed Git evidence refuse", () => {
  const nested = join(pilot.dir, "nested");
  mkdirSync(nested);
  for (const [cwd, legacy] of [["relative", repo.dir], [pilot.dir, "relative"], [nested, repo.dir], ["/missing", repo.dir]]) {
    expect(verifyPilotWorkspace(cwd!, legacy!, isolatedRunner).ok).toBe(false);
  }
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, { run: () => ({ code: 1, stdout: "", stderr: "fixture Git failure" }) }).ok).toBe(false);
});

test("temporary resolve-docs siblings still share the pilot common directory", () => {
  pilot.git("worktree", "add", "-q", "-b", "spec-driven/resolve-docs-hidden", join(repo.root, "temporary"));
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner).ok).toBe(false);
});

test("a sole linked tree of a bare repository is not an independent checkout", () => {
  const linked = join(repo.root, "linked");
  repo.git("--git-dir", repo.origin, "worktree", "add", "--detach", linked, "main");
  expect(verifyPilotWorkspace(linked, repo.dir, isolatedRunner).ok).toBe(false);
});

const root = realpathSync(join(import.meta.dir, "../../../.."));
const open = "docs/specs/_backlog/cart-totals.md";
const closed = "docs/specs/_backlog/_closed/cart-totals.md";
const idea = `---\ntitle: Cart totals\npriority: p1\n---\n${quote}\n`;
let deps: CodexEntryDeps;
let commands: string[], cwd: string;

beforeEach(() => {
  cwd = realpathSync(pilot.dir);
  commands = [];
  deps = {
    checkPlanning: planningRefusal,
    env: { CODEX_THREAD_ID: own }, assets: { root, version: "test", revision: "expected" }, hookStateDir: repo.root,
    runner: { run(argv, options) {
      commands.push(argv.join(" "));
      return isolatedRunner.run(argv, options);
    } },
    now: () => "2026-12-11T22:00:00Z", observe: fixtureObserver({ [own]: nativeThread(own, cwd) }, []),
  };
});

function request(mode: string): CodexEntryRequest {
  return planningRequest(mode, root, cwd, repo.dir);
}

async function output(mode: string, ...command: string[]) {
  const result = await runCodexEntry({ ...request(mode), command: command.length ? command : undefined }, deps);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

test("capture, promote, prep and create share a native root and leave origin and the board untouched", async () => {
  const refs = () => pilot.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  expect(await output("idea")).toContain("No open idea");
  pilot.write(open, idea);
  expect(await output("idea", "doctor", slug)).toContain("clean (1 idea)");
  expect(await output("idea", "list", "table", "cart")).toContain("Cart totals");
  pilot.commitAll("captured");
  expect(await output("prep")).toContain(`Read ${open} first`);
  stub(pilot);
  mkdirSync(join(pilot.dir, "docs/specs/_backlog/_closed"));
  pilot.git("mv", open, closed);
  pilot.write(closed, idea.replace("priority:", `resolution: promoted → ${dir}/\npriority:`));
  const prep = await output("prep");
  expect(prep).toContain("stop for user confirmation");
  expect(prep).toContain("product-brief.md");
  expect(await output("prep", "graph", "files", "src/cart.ts")).toContain("No spec");
  pilot.commitAll("brief");
  research(pilot);
  pilot.commitAll("locked");
  const creating = await output("create");
  expect(creating).toContain("2026-12-11-craft-cart.md");
  expect(creating).toContain("phasing before writing");
  plan(pilot);
  expect(await output("create", "doctor", slug, "--file", "phases/phase-2-post.md")).toContain("clean (1 file)");
  expect(await output("create", "doctor", slug)).toContain("clean (1 spec)");
  const ready = await output("create", "ready", slug);
  expect(ready).toContain("PR A: phases 1");
  expect(ready).toContain("Task phases (no PR): 2");
  expect(ready).toContain("Waiting: 2");
  pilot.commitAll("plan");
  expect(pilot.git("show", "HEAD:" + closed)).toContain(quote);
  expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toBe(brief.trim());
  expect(refs()).toBe(before);
  expect(commands.some((command) => /\b(push|fetch|update-ref|commit|merge |checkout|pull|add)\b/.test(command))).toBe(false);
  expect(existsSync(hookDir(own, repo.root))).toBe(false);
  expect(existsSync(join(cwd, ".git/spec-board"))).toBe(false);
}, 30000);

test("existing plans refuse prep and create, including validation after commit", async () => {
  plan(pilot);
  for (const mode of ["prep", "create"]) expect(await runCodexEntry(request(mode), deps)).toMatchObject({
    ok: false, reason: expect.stringContaining("already exists"),
  });
  pilot.commitAll("existing");
  expect((await runCodexEntry({ ...request("create"), command: ["doctor", slug] }, deps)).ok).toBe(false);
});

test("seed and inherited research survive, but cannot replace implementation recon or the same thread", async () => {
  pilot.write(dir + "/seed.md", quote);
  pilot.write(dir + "/research/2026-12-11-wave-0-cart.md", "---\nlens: inherited\n---\n# Earlier\n");
  expect(await output("prep")).toContain("wave-0-cart");
  stub(pilot);
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
  research(pilot);
  for (const fromPrep of ["other", undefined]) expect((await runCodexEntry({ ...request("create"), fromPrep }, deps)).ok).toBe(false);
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
  pilot.commitAll("locked");
  expect(await output("create")).toContain("seed.md");
  pilot.write(dir + "/product-brief.md", "Different business decision");
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
});

test("a configured board, ambiguous settings, a joined stub and unresolved claims block planning", async () => {
  withSettings(repo);
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  rmSync(join(repo.dir, SETTINGS_FILE));
  pilot.write(SETTINGS_FILE, "---\nboard: { record: maybe }\n---\n");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  rmSync(join(cwd, SETTINGS_FILE));
  pilot.write(dir + "/progress.md", JOINED_STUB);
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  rmSync(join(cwd, dir, "progress.md"));
  pilot.write(".git/spec-board/claims/cart#2.json", "{");
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
});

test("a joined stub in the original checkout blocks planning even when absent from the pilot", async () => {
  const progress = dir + "/progress.md";
  repo.write(progress, JOINED_STUB);
  const blocked = { ok: false, reason: expect.stringContaining("board") };
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  repo.commitAll("joined plan");
  rmSync(join(repo.dir, progress));
  expect(await runCodexEntry(request("create"), deps)).toMatchObject(blocked);
  expect(existsSync(join(cwd, progress))).toBe(false);
});

test("a local deletion cannot hide the published joined stub from planning", async () => {
  const progress = dir + "/progress.md";
  repo.write(progress, JOINED_STUB);
  repo.commitAll("joined plan");
  repo.git("push", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  for (const copy of [repo, pilot]) {
    copy.git("rm", progress);
    copy.commitAll("local removal");
  }
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
});

test("live origin evidence must still be available with the record absent and current settings present locally", async () => {
  withSettings(repo);
  repo.commitAll("board");
  repo.git("push", "origin", "main");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  pilot.git("pull", "--ff-only", "origin", "main");
  pilot.git("rm", SETTINGS_FILE);
  pilot.commitAll("disable locally");
  expect(await runCodexEntry(request("idea"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  pilot.git("remote", "set-url", "origin", join(repo.root, "missing"));
  expect(await runCodexEntry(request("idea"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("cannot verify") });
});

test("remote, cached and queued records each stop file planning even with no settings", async () => {
  const head = pilot.git("rev-parse", "HEAD");
  pilot.git("--git-dir", repo.origin, "update-ref", "refs/spec-claims/cart-totals/1", head);
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("claim") });
  pilot.git("--git-dir", repo.origin, "update-ref", "-d", "refs/spec-claims/cart-totals/1");
  pilot.git("--git-dir", repo.origin, "update-ref", RECORD_REF, head);
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  pilot.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
  pilot.git("update-ref", RECORD_TRACKING_REF, head);
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  pilot.git("update-ref", "-d", RECORD_TRACKING_REF);
  pilot.write(".git/spec-board/outbox/1.json", "{");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("remote-free pilot checks local settings again after discovery and rejects linked paths", async () => {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  expect(await output("prep")).toContain("File-backed local planning");
  const observe = deps.observe;
  deps.observe = async (input) => { withSettings(pilot); return observe(input); };
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  deps.observe = observe;
  rmSync(join(cwd, SETTINGS_FILE));
  symlinkSync(repo.dir, join(cwd, dir));
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("implementation alone cannot stand in for the craft lock", async () => {
  stub(pilot);
  research(pilot);
  pilot.write(dir + "/research/2026-12-11-craft-cart.md", "---\nlens: craft\n---\n");
  pilot.commitAll("partial");
  expect(await output("prep")).toContain("craft-cart.md");
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
});

test("resume preserves committed prep and rechecks board authority after discovery on each request", async () => {
  stub(repo);
  research(repo);
  repo.commitAll("earlier prep session");
  repo.git("push", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  const head = pilot.git("rev-parse", "HEAD");
  const prep = await output("prep");
  expect(prep).toContain("prep in progress");
  expect(prep).toContain("stop for user confirmation");
  expect(prep).toContain("lock check");
  expect(await output("create")).toContain("does not prove approval");

  const observe = deps.observe;
  deps.observe = async (input) => {
    const snapshot = await observe(input);
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, head);
    return snapshot;
  };
  const blocked = { ok: false, reason: expect.stringContaining("board") };
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  deps.observe = observe;
  expect(await runCodexEntry({ ...request("create"), command: ["doctor", slug] }, deps)).toMatchObject(blocked);
  expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).toBe(head);
  expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(head);
  for (const copy of [repo, pilot]) {
    expect(copy.git("status", "--porcelain", "--ignored")).toBe("");
    expect(copy.git("rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(copy.dir, ".git/spec-board"))).toBe(false);
  }
  expect(existsSync(hookDir(own, repo.root))).toBe(false);
  expect(commands.some((command) => /\b(push|fetch|update-ref|commit|merge |checkout|pull|add)\b/.test(command))).toBe(false);
}, 15000);

test("a captured idea can start prep with missing parents, docs alone or sibling specs in the original", async () => {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  pilot.write(open, idea);
  pilot.commitAll("captured idea");
  const check = async () => {
    expect(await output("prep")).toContain(`Read ${open} first`);
    expect(existsSync(join(repo.dir, dir))).toBe(false);
  };
  await check();
  repo.write("docs/README.md", "Other docs");
  await check();
  repo.write("docs/specs/shipping/CLAUDE.md", "# Shipping");
  repo.write("docs/specs/_backlog/another.md", "Other idea");
  repo.commitAll("existing specs");
  repo.write("docs/specs/shipping/seed.md", "Unrelated local edit");
  await check();
  expect(await runCodexEntry(request("create"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("finish prep first") });
  stub(pilot);
  research(pilot);
  pilot.commitAll("approved prep");
  expect(await output("create")).toContain("phasing before writing");
}, 15000);

test("absent prep cannot hide deleted evidence, ignored research, unsafe parents or Git warnings", () => {
  const original = gitAt(repo.dir, isolatedRunner);
  const check = () => prepRefusal(original, gitAt(cwd, isolatedRunner), dir, "prep");
  const parent = join(repo.dir, "docs/specs");
  repo.write("docs/specs/shipping/CLAUDE.md", "# Shipping");
  repo.write(".gitignore", dir + "/research/\n");
  repo.commitAll("sibling and ignore rule");
  expect(check()).toBeUndefined();
  if (process.getuid?.() !== 0) {
    for (const mode of [0o100, 0o000]) {
      chmodSync(parent, mode);
      try { expect(check()).toContain("original checkout"); }
      finally { chmodSync(parent, 0o755); }
    }
  }
  symlinkSync("missing", join(repo.dir, dir));
  expect(check()).toContain("original checkout");
  rmSync(join(repo.dir, dir));
  research(repo);
  expect(check()).toContain("original checkout");
  rmSync(join(repo.dir, dir), { recursive: true });
  stub(repo);
  repo.commitAll("original prep");
  rmSync(join(repo.dir, dir), { recursive: true });
  expect(check()).toContain("original checkout");
  repo.git("add", "-u");
  expect(repo.git("ls-files", "--", dir)).toBe("");
  expect(check()).toContain("original checkout");
});

test("unpublished prep in the original checkout cannot be silently replaced in the pilot", async () => {
  stub(repo);
  const blocked = { ok: false, reason: expect.stringContaining("original checkout") };
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  repo.git("add", dir);
  expect(await runCodexEntry({ ...request("create"), fromPrep: undefined }, deps)).toMatchObject(blocked);
  repo.commitAll("unpublished brief");
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  expect(existsSync(join(cwd, dir))).toBe(false);
  stub(pilot);
  pilot.write(dir + "/product-brief.md", "Independent draft");
  pilot.commitAll("different brief under the same name");
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toBe("Independent draft");
  expect(repo.git("show", "HEAD:" + dir + "/product-brief.md")).toBe(brief.trim());
}, 15000);

test("a clean status cannot vouch for prep evidence hidden by index flags", async () => {
  stub(pilot);
  research(pilot);
  pilot.commitAll("complete research");
  const path = dir + "/product-brief.md";
  for (const flag of ["assume-unchanged", "skip-worktree"]) {
    pilot.git("update-index", "--" + flag, path);
    pilot.write(path, "Unapproved replacement");
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(await runCodexEntry(request("create"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("prep evidence") });
    pilot.git("update-index", "--no-" + flag, path);
    pilot.write(path, brief);
  }
  expect(await output("create")).toContain("phasing before writing");
}, 15000);

test("an unstaged deletion cannot hide staged board settings or a joined stub", async () => {
  withSettings(repo);
  repo.git("add", SETTINGS_FILE);
  rmSync(join(repo.dir, SETTINGS_FILE));
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  repo.git("rm", "--cached", SETTINGS_FILE);
  pilot.write(dir + "/progress.md", JOINED_STUB);
  pilot.git("add", dir);
  rmSync(join(cwd, dir, "progress.md"));
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("the original checkout cannot hide a file plan or unresolved claim from a new target", async () => {
  repo.write(".git/spec-board/claims/cart#2.json", "{");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  rmSync(join(repo.dir, ".git/spec-board/claims/cart#2.json"));
  plan(repo);
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test.each(["fresh", "configured"])("ordinary planning through packaged Codex in a %s project", project =>
  ordinaryPlanningChecks(repo, pilot, project === "fresh"), 90_000);

test("ordinary planning keeps existing file specs, explicit opt-outs and originless projects file-backed", async () => {
  const filePolicy = { docs: "branch", board: { record: false } };
  const progress = "docs/specs/existing/progress.md";
  const original = "- [ ] Phase 1";
  expect(loadSettings(repo.dir)).toMatchObject({ docs: "main", board: { record: true } });
  repo.write("docs/specs/existing/CLAUDE.md", "# Existing");
  repo.write(progress, original);
  expect(loadSettings(repo.dir)).toMatchObject(filePolicy);
  expect(loadSettings(repo.dir, "origin")).toMatchObject(filePolicy);
  const project = realpathSync(repo.dir);
  const author = { thread: { ...nativeThread(own, project).thread, status: { type: "active", activeFlags: [] } } };
  const args = ["--skill", join(root, "skills/spec/SKILL.md"), "--request", "create existing", "--revision", deps.assets.revision];
  await expect(runCodexCommand(args, project, { ...deps, observe: fixtureObserver({ [own]: author }, []) }))
    .rejects.toThrow("Spec already exists");
  expect(readFileSync(join(project, progress), "utf8")).toBe(original);
  pilot.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: off\n---\n");
  expect(loadSettings(pilot.dir)).toMatchObject({ docs: "main", board: { record: false } });
  rmSync(join(pilot.dir, SETTINGS_FILE));
  pilot.git("remote", "remove", "origin");
  expect(loadSettings(pilot.dir)).toMatchObject(filePolicy);
});
