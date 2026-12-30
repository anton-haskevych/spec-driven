import { hubFolder, valueOf } from "./hub-fixture";
import { projectHere } from "../workspaces/clone-hub";
import { loadMainline } from "../mainline/load";
import { previewCrew } from "../commands/crew/preview-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { run } from "../dispatch";
import { joinedSpecState } from "../plan/state-source";
import { documentsAt } from "../mainline/main-documents";
import { gitAt } from "../core/git";
import { readyCommand } from "../commands/ready";
import { planCommand } from "../commands/plan";
import { crewInHub } from "./crew-in-hub";
import { fakeCheckout, joinDeps } from "./command-deps";
import { withCommits } from "./committed-tree";
import { seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc } from "./record-factories";
import { createTree, joinedFiles, withSettings } from "./tree";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { importScanner } from "./real-git/scan";

test("plan and worker readers cannot reach placement or sender setup through helpers", () => {
  const tools = join(import.meta.dir, "..");
  const scanner = importScanner(tools);
  const entry = (name: string) => join(tools, name + ".ts");
  const effects = ["crew/launch-ports", "commands/crew/crew-launcher", "sync/start-sender"].map(entry);
  for (const reader of ["plan/read-plans", "commands/crew/proposed-readiness", "commands/crew/preview-crew", "commands/crew/show-crew", "commands/crew/check-worker"])
    expect(scanner.reaches(entry(reader), effects), reader).toBeFalse();
  const launch = entry("commands/crew/launch-worker");
  expect(scanner.reaches(launch, [entry("crew/launch-ports")])).toBeTrue();
  expect(scanner.reaches(launch, [entry("commands/crew/tick-crew")])).toBeFalse();
});

test("show and its recommendation share one board, even if a later read would disagree", async () => {
  const f = await crewInHub();
  try {
    const board = f.board();
    joinedFiles(f.tree, board.plans.joined("alpha")!.phases);
    let reads = 0;
    f.deps.observeBoard = async () => ++reads === 1 ? { ok: true, value: board } : { ok: false, reason: "changed" };
    const result = await planCommand(f.root, ["show", "alpha", "--json"], f.deps);
    expect(reads).toBe(1);
    expect(JSON.parse(result)).toMatchObject({ phases: [{ id: "1" }, { id: "2" }], readiness: expect.stringContaining("Crew picks") });
  } finally { f.cleanup(); }
});

test("a named plan reads incoming references without fetching unrelated joined prose", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    const main = "c".repeat(40);
    const checkout = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: [
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: main }],
      [["git", "rev-parse", "--show-prefix"], { stdout: "" }],
    ] });
    const git = withCommits(checkout.runner);
    const alpha = [phaseDoc()];
    joinedFiles(tree, alpha);
    checkout.record.tracking = seedRecord(checkout.record, { ...joinedDocs("alpha", alpha),
      ...joinedDocs("beta", [phaseDoc({ sameFilesAs: ["alpha#1"], needsMerged: ["alpha"] })]), ...joinedDocs("other", alpha) });
    git.write(main, "docs/specs/beta/CLAUDE.md", "# Beta");
    git.write(main, "docs/specs/other/CLAUDE.md", "# Other");
    git.write(main, "docs/specs/other/phases/phase-1.md", "unrelated prose");
    const batches: string[] = [];
    const runner: typeof git.runner = { run(argv, options) {
      if (argv[1] === "cat-file" && argv[2] === "--batch") batches.push(...(options?.stdin ?? "").trim().split("\n"));
      return git.runner.run(argv, options);
    } };
    const text = await planCommand(tree.root, ["show", "alpha"], joinDeps({ runner, seams: checkout.seams }));
    expect(text).toContain("beta Phase 1 same-files-as alpha#1");
    expect(text).toContain("beta Phase 1 needs-merged alpha");
    expect(batches).toHaveLength(2);
    const all = documentsAt(gitAt(tree.root, runner), main);
    expect(all.ok && all.value.named("other")[0]?.read("phases/phase-1.md")).toBe("unrelated prose");
  } finally { tree.cleanup(); }
});

test("reading peer edges leaves phase prose unopened until requested", async () => {
  const f = await crewInHub();
  try {
    const plan = f.board().plans.joined("alpha")!;
    const opened: string[] = [];
    const peer = joinedSpecState({ name: "alpha" }, path => {
      if (path.startsWith("phases/")) opened.push(path);
      return "# Phase";
    }, plan);
    expect(peer.phases[0]?.edges.declared).toBeTrue();
    expect(opened).toEqual([]);
    expect(peer.phases[0]?.entry).toContain("# Phase");
    expect(opened).toEqual([plan.phases[0]!.file]);
  } finally { f.cleanup(); }
});

test("build order and preview share the session board", async () => {
  const f = await crewInHub();
  try {
    const board = f.board();
    joinedFiles(f.tree, board.plans.joined("alpha")!.phases);
    let reads = 0;
    f.deps.observeBoard = async () => { reads++; return { ok: true, value: board }; };
    const result = await readyCommand(f.root, ["alpha", "--order"], f.deps);
    expect(reads).toBe(1);
    expect(result).toContain("Crew picks");
  } finally { f.cleanup(); }
});

test("a directed plan refreshes once without settling PRs or waking a sender", async () => {
  const f = await crewInHub();
  try {
    joinedFiles(f.tree, f.board().plans.joined("alpha")!.phases);
    const writes: (false | undefined)[] = [];
    f.deps.upkeep = () => ({ ok: true, value: {
      hub: f.crews.hub, project: f.crews.project, news: () => 0, close() {},
      freshness: () => ({ ok: false, reason: "not known" }), current: async () => {},
      refresh: async need => { writes.push(need.writes); return true; },
    } });
    const text = await run(["crew", "direct", "--spec", "alpha", "plan", "show", "alpha"], f.root, { deps: f.deps, crews: f.crews });
    expect(text).toContain("Crew picks");
    expect(writes).toEqual([false]);
    expect(f.sent()).toBe(0);
  } finally { f.cleanup(); }
});

test("show and revision agree before and after review, and keep outstanding decisions", async () => {
  const f = await crewInHub();
  try {
    const board = f.board();
    const { run } = f.deps.runner;
    f.deps.runner.run = (argv, options) => ["git remote", "git ls-remote --heads origin",
      "git for-each-ref --format=%(refname:short) refs/heads/"].includes(argv.join(" "))
      ? { code: 0, stdout: "", stderr: "" } : run(argv, options);
    const state = board.states.get("alpha")!;
    const plan = board.plans.joined("alpha")!;
    delete plan.spec.specBranch;
    delete board.nodes.get("alpha")!.specBranch;
    board.plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", plan.phases, plan.spec)) });
    joinedFiles(f.tree, plan.phases);
    f.deps.observeBoard = async () => ({ ok: true, value: board });
    const draft = { planVersion: 1, changes: [{ setPhase: { phase: "1", fields: { title: "Collect" } } }] };
    const file = f.tree.write("draft.json", JSON.stringify(draft));
    const prediction = async (...args: string[]) => {
      const output = await planCommand(f.root, args, f.deps);
      expect(output).toStartWith("{");
      return JSON.parse(output).readiness;
    };
    const show = () => prediction("show", "alpha", "--json");
    const preview = () => prediction("revise", "alpha", "--file", file);
    f.tree.write("docs/specs/alpha/reviews/local.md", "# Local only");
    state.reviewed = false;
    expect(await show()).toContain("review first");
    expect(await preview()).toContain("review first");
    state.reviewed = true;
    expect(await show()).toContain("Crew picks 1");
    expect(await preview()).toContain("Crew picks 1");
    const question = questionDoc({ about: "alpha#1", kind: "question" });
    board.plans = planSourceOf({ kind: "read", live: true, view: viewOf({
      ...joinedDocs("alpha", plan.phases, plan.spec), [questionDocPath("alpha", question.id)]: question,
    }) });
    expect(await preview()).toContain("decision alpha#1");
    expect(f.sent()).toBe(0);
  } finally { f.cleanup(); }
});

test("only explicit question changes replace the observed targets", async () => {
  const f = await crewInHub();
  try {
    const board = f.board();
    const alpha = board.plans.joined("alpha")!;
    const question = questionDoc({ about: "alpha#1", kind: "question" });
    board.plans = planSourceOf({ kind: "read", live: true, view: viewOf({
      ...joinedDocs("alpha", alpha.phases, alpha.spec), [questionDocPath("alpha", question.id)]: question,
    }) });
    const proposed = new Map([["alpha", alpha]]);
    const targets = () => selectionWorld(board, f.deps.now(), proposed).questions.map(q => q.about);
    expect(targets()).toEqual(["alpha#1"]);
    proposed.set("alpha", { ...alpha, questions: [] });
    proposed.set("beta", { ...alpha, spec: { ...alpha.spec, name: "beta" }, questions: [{ ...question, about: "beta#2" }] });
    expect(targets()).toEqual(["beta#2"]);
  } finally { f.cleanup(); }
});

test.each([false, true])("a preview counts an unsent change of the observed record only when it is stuck: %s", async held => {
  const f = await crewInHub();
  try {
    const board = f.board();
    const record = board.plans.record;
    if (record.kind !== "read") throw Error("missing record");
    record.unsent = [{ id: 17, command: "phase set", args: { spec: "alpha" }, held, commonDir: f.common, marker: "m", madeAt: f.now() }];
    const result = await previewCrew(f.root, "alpha", f.crews, f.deps, { board });
    expect(result).toContain(held ? "unpublished board change #17" : "Crew picks 1");
  } finally { f.cleanup(); }
});

test("named session reads resolve published settings before selecting peer phase blobs", () => {
  const tree = createTree();
  using home = hubFolder();
  const before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  try {
    const sha = "b".repeat(40), now = new Date();
    const checkout = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: [
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: sha }],
      [["git", "rev-parse", "--show-prefix"], { stdout: "" }],
      [["git", "log", "-1", "--format=%cI", sha], { stdout: now.toISOString() }],
    ] });
    const files = withCommits(checkout.runner);
    files.write(sha, "docs/specs/_playbook/settings.md", "---\nboard:\n  record: on\n---");
    files.write(sha, "docs/specs/beta/CLAUDE.md", "# Beta");
    files.write(sha, "docs/specs/beta/phases/phase-1.md", "frozen");
    files.write(sha, "docs/specs/gamma/CLAUDE.md", "# Gamma");
    files.write(sha, "docs/specs/gamma/progress.md", "legacy plan");
    let blobs = 0;
    const git = gitAt(tree.root, { run(argv, options) {
      if (argv[1] === "cat-file" && argv[2] === "--batch") blobs += options!.stdin!.trim().split("\n").length;
      return argv[1] === "remote" ? checkout.runner.run(argv, options) : files.runner.run(argv, options);
    } });
    const readAt = now.getTime();
    const view = viewOf(joinedDocs("beta", [phaseDoc({ needs: ["alpha#1"] })]));
    const shared = { readAt, record: { view, readAt, unsent: [] }, tips: [], cloudPushes: new Map(),
      claims: { ok: true as const, value: [] }, pulls: { readAt, lists: { open: [], recent: [] } } };
    const result = loadMainline(git, "main", { now, from: "hub", timeoutMs: 1000, shared, names: ["alpha"] });
    if (!result.ok) throw Error(result.reason);
    expect(result.value.nodes.get("beta")?.phases[0]?.waits).toEqual(["alpha#1"]);
    expect(result.value.states.get("gamma")?.fileProgress).toBe("legacy plan");
    expect(blobs).toBe(4);
    const project = projectHere(git)!.project;
    home.raw(db => db.run("INSERT INTO synced (project, main_name, main_tip) VALUES (?, 'main', ?)", [project, sha]));
    const all = () => valueOf(documentsAt(git, sha)).named("beta")[0]!.read("phases/phase-1.md");
    expect(all()).toBe("frozen");
    blobs = 0;
    const cached = valueOf(loadMainline(git, "main", { now, from: "hub", timeoutMs: 1000, shared, names: ["alpha"] }));
    expect(cached.states.get("beta")?.spec.read("phases/phase-1.md")).toBeUndefined();
    expect(cached.states.get("gamma")?.fileProgress).toBe("legacy plan");
    expect(all()).toBe("frozen");
    expect(blobs).toBe(0);
  } finally {
    if (before === undefined) delete process.env.SPEC_HUB;
    else process.env.SPEC_HUB = before;
    tree.cleanup();
  }
});
