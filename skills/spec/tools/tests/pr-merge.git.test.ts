import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prCommand } from "../commands/pr";
import { PR_MERGE_USAGE, prMerge } from "../commands/pr/merge";
import { gitAt, stateDir } from "../core/git";
import type { RunResult, Runner } from "../core/run";
import { readEvents } from "../pr/babysit/log";
import type { PrView } from "../pr/checks/types";
import { specPrNumbers } from "../pr/resolve";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { check, ghPrViewJson, phasedSpecFiles } from "./pr-factories";
import { routeGh, sequencedRunner } from "./stub-runner";
import { fakeClock } from "./fake-clock";
import { ALPHA_PHASES, joinedRepo } from "./joined-repo";
import { prOpen } from "../commands/pr/open";
import { phaseDocPath, prDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import type { RecordOp } from "../record/plan-writes";
import { readPlansNow } from "../plan/read-plans";
import { stagesOf } from "../plan/work-left";
import { phaseDoc, task } from "./record-factories";
import { writeRecord } from "../record/write";

const BRANCH = "feat/billing-pr-a";
const HEAD = "1a2b3c4d5e6f";
const MERGE_SHA = "9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c";
const OPENING = "docs/specs/billing/pr-opening.md";
const SPEC_STATE = "# PR Opening\n\n## Spec state\n\nDone: phase 1.\n\n## Pre-PR checks\n\n- [ ] tests\n";
const LINE = "PR #921 merged 2026-10-10 as 9b0c1d2 (merge).";
const GREEN = [check({ name: "Backend Tests" }), check({ name: "Vercel – crm-dance-landing", bucket: "running" })];
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");

type Reply = [readonly string[], Partial<RunResult>[]];

describe("pr merge", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  afterEach(() => repo?.cleanup());

  function setup(settings = "---\npr:\n  merge: merge\nchecks:\n  external: [\"Vercel*\"]\n---\n") {
    repo = repoWithOrigin("spec-pr-merge-");
    const spec = { "CLAUDE.md": "---\nstatus: active\n---\n", ...phasedSpecFiles([{ id: "1", title: "Invoices", pr: "A" }]) };
    for (const [path, text] of Object.entries(spec)) repo.write(`docs/specs/billing/${path}`, text);
    repo.write(OPENING, SPEC_STATE);
    repo.write("docs/specs/_playbook/settings.md", settings);
    repo.commitAll("spec");
    repo.git("push", "-q", "origin", "main");
    tree = repo.addWorktree("tree", BRANCH);
  }

  function gh(view: Partial<PrView>, extra: Reply[] = [], runs: object[] = []) {
    const stub = sequencedRunner([
      [["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]],
      [["gh", "run", "list", "--commit", HEAD], [{ stdout: JSON.stringify(runs) }]],
      [["gh", "pr", "view"], [{ stdout: ghPrViewJson({ number: 921, headRefOid: HEAD, headRefName: BRANCH, ...view }) }]],
      ...extra,
    ]);
    return { stub, runner: routeGh(stub, isolatedRunner) };
  }
  const put = (result: Partial<RunResult>): Reply => [["gh", "api", "-X", "PUT"], [result]];
  const merged = () => put({ stdout: fixture("gh-merge-200.json") });
  const now = () => new Date("2026-10-10T21:58:00");
  const merge = (args: string[], runner: ReturnType<typeof gh>["runner"]) =>
    prMerge(tree.dir, args, { runner, now });
  const onMain = () => repo.git("--git-dir", repo.origin, "show", `main:${OPENING}`);
  const mainCommits = () => Number(repo.git("--git-dir", repo.origin, "rev-list", "--count", "main"));
  const events = () => {
    const dir = stateDir(gitAt(tree.dir, isolatedRunner), "babysit");
    return dir.ok ? readEvents(dir.value, 921).events : [];
  };

  test("green: merges with pr.merge pinned to the head, lands the merge line on main and logs merged", async () => {
    setup();
    const { stub, runner } = gh({ checks: GREEN }, [merged()]);
    expect(await merge(["billing", "A"], runner)).toBe("Merged: #921 · merge · 9b0c1d2");
    expect(stub.calls.find((call) => call[2] === "-X")).toEqual(["gh", "api", "-X", "PUT", "repos/{owner}/{repo}/pulls/921/merge", "-f", "merge_method=merge", "-f", `sha=${HEAD}`]);
    expect(onMain()).toContain(`Done: phase 1.\n${LINE}\n\n## Pre-PR checks`);
    expect(specPrNumbers(onMain())).toEqual([921]);
    expect(events()).toEqual([{ at: now().toISOString(), event: "merged", sha: "9b0c1d2", detail: "merge · 9b0c1d2" }]);
  });

  test("not green: refuses with what blocks it and never PUTs", async () => {
    setup();
    const { stub, runner } = gh({ checks: [check({ name: "E2E Tests", bucket: "fail" })] });
    expect(await merge(["921"], runner)).toBe("pr merge: not green — E2E Tests failed");
    expect(stub.calls.some((call) => call[2] === "-X")).toBe(false);
  });

  test("a green list while a run of the head is still going: refuses and never PUTs", async () => {
    setup();
    const { stub, runner } = gh({ checks: GREEN }, [merged()], [{ databaseId: 3788, status: "queued", conclusion: "" }]);
    expect(await merge(["921"], runner)).toBe("pr merge: not green — queued: run 3788 (its checks are not listed yet)");
    expect(stub.calls.some((call) => call[2] === "-X")).toBe(false);
  });

  test("--now merges whatever the checks say; --method beats pr.merge", async () => {
    setup();
    const { stub, runner } = gh({ checks: [check({ name: "E2E Tests", bucket: "running" })] }, [merged()]);
    expect(await merge(["921", "--now", "--method", "squash"], runner)).toBe("Merged: #921 · squash · 9b0c1d2");
    expect(stub.calls.find((call) => call[2] === "-X")).toContain("merge_method=squash");
    expect(onMain()).toContain("PR #921 merged 2026-10-10 as 9b0c1d2 (squash).");
  });

  test("no method anywhere: refuses naming the setting", async () => {
    setup("---\npr:\n  draft: true\n---\n");
    const { runner } = gh({ checks: [check()] });
    expect(await merge(["921"], runner)).toBe("pr merge: pr.merge is not set; pass --method or set it in docs/specs/_playbook/settings.md");
  });

  test("head moved: GitHub's 409 is the refusal and nothing lands on main", async () => {
    setup();
    const before = mainCommits();
    const message = "Head branch was modified. Review and try the merge again.";
    const { runner } = gh({ checks: GREEN }, [put({ code: 1, stdout: fixture("gh-merge-409.json"), stderr: `gh: ${message} (HTTP 409)\n` })]);
    expect(await merge(["921"], runner)).toBe(`pr merge: GitHub refused (409) — ${message}`);
    expect(mainCommits()).toBe(before);
    expect(events()).toEqual([]);
  });

  test("landing refused: the merge stands and the last line says the line didn't land", async () => {
    setup();
    const hook = join(repo.origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    const { runner } = gh({ checks: GREEN }, [merged()]);
    const lines = (await merge(["921"], runner)).split("\n");
    expect(lines[0]).toBe("Merged: #921 · merge · 9b0c1d2");
    expect(lines.at(-1)).toMatch(/^pr merge: merged; merge line not landed — push to main refused: .*(declined|protected branch)/);
  });

  test("already merged: lands a missing line once, then changes nothing", async () => {
    setup();
    const { stub, runner } = gh({ state: "MERGED", mergeCommit: MERGE_SHA });
    expect(await merge(["921"], runner)).toBe("Merged: #921 · merge · 9b0c1d2");
    const after = mainCommits();
    expect(await merge(["921"], gh({ state: "MERGED", mergeCommit: MERGE_SHA }).runner)).toBe("Merged: #921 · merge · 9b0c1d2");
    expect(mainCommits()).toBe(after);
    expect(onMain().split(LINE)).toHaveLength(2);
    expect(stub.calls.some((call) => call[2] === "-X")).toBe(false);
  });

  test("a closed PR is refused; bad args print usage; the pr group routes merge", async () => {
    setup();
    expect(await merge(["921"], gh({ state: "CLOSED" }).runner)).toBe("pr merge: #921 is closed, not merged");
    expect(await prMerge(tree.dir, ["--method", "fast-forward"])).toBe("pr merge: --method takes squash, merge or rebase");
    expect(await prMerge(tree.dir, ["a", "b", "c"])).toBe(`usage: ${PR_MERGE_USAGE}`);
    expect(await prCommand(tree.dir, ["merge", "a", "b", "c"])).toBe(`usage: ${PR_MERGE_USAGE}`);
  });
});

describe("pr merge on a joined spec (real git)", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());
  const onRecord = (path: string) => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${path}`));

  test("writes the merge onto the PR document and lands nothing on main", async () => {
    repo = joinedRepo("spec-pr-merge-joined-");
    const tree = repo.addWorktree("tree", "feat/alpha");
    const before = Number(repo.git("--git-dir", repo.origin, "rev-list", "--count", "main"));
    const stub = sequencedRunner([
      [["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]],
      [["gh", "run", "list", "--commit", HEAD], [{ stdout: "[]" }]],
      [["gh", "pr", "view"], [{ stdout: ghPrViewJson({ number: 31, headRefOid: HEAD, headRefName: "feat/alpha", checks: [check({ name: "Backend Tests" })] }) }]],
      [["gh", "api", "-X", "PUT"], [{ stdout: fixture("gh-merge-200.json") }]],
    ]);
    const line = await prMerge(tree.dir, ["alpha", "--method", "squash"], { runner: routeGh(stub, isolatedRunner), now: () => new Date("2026-11-12T00:01:00"), env: {} });
    expect(line).toBe("Merged: #31 · squash · 9b0c1d2");
    expect(onRecord(prDocPath("alpha", "default"))).toEqual({ group: "default", branch: "feat/alpha", state: "merged", number: 31, headRefOid: HEAD, mergedAt: "2026-11-12", mergedSha: MERGE_SHA, method: "squash" });
    expect(Number(repo.git("--git-dir", repo.origin, "rev-list", "--count", "main"))).toBe(before);
  }, 30_000);

  test("a squash merge credits the phase it submitted, even from a clone that never had the branch", async () => {
    repo = joinedRepo("spec-pr-merge-proof-");
    const tree = repo.addWorktree("tree", "feat/alpha");
    tree.write("src/alpha.ts", "export {};\n");
    tree.commitAll("alpha");
    const work = tree.git("rev-parse", "HEAD");
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw Error("no origin");
    const [first, ...rest] = ALPHA_PHASES;
    const finished = { ...first, tasks: first!.tasks.map((task) => ({ ...task, done: true, evidence: `${work} on origin/feat/alpha` })) };
    await writeRecord(port, () => ({ ops: [{ op: "replace", path: phaseDocPath("alpha", "2"), doc: finished }] }), { validate: validateRecordDoc });
    const env = { now: () => new Date("2026-11-12T00:01:00"), env: {} };
    const opening = sequencedRunner([
      [["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]],
      [["gh", "pr", "view", "feat/alpha"], [{ code: 1, stderr: 'no pull requests found for branch "feat/alpha"' }]],
      [["gh", "pr", "create"], [{ stdout: "https://github.com/acme/app/pull/33\n" }]],
    ]);
    await prOpen(tree.dir, ["alpha"], { runner: routeGh(opening, isolatedRunner), clock: fakeClock(), ...env });
    expect(onRecord(prDocPath("alpha", "default")).delivery.phases).toEqual([{ id: "2", tasks: ["2.3", "2.4", "2.5"], commits: [work] }]);

    // GitHub: a fix lands on the PR, the squash reaches main, the branch goes and only refs/pull keeps the head.
    tree.write("src/alpha.ts", "export const fixed = true;\n");
    tree.commitAll("fix");
    const head = tree.git("rev-parse", "HEAD");
    repo.git("merge", "-q", "--squash", "feat/alpha");
    repo.commitAll("alpha (#33)");
    repo.git("push", "-q", "origin", "main", `${head}:refs/pull/33/head`, ":refs/heads/feat/alpha");
    const merged = repo.git("rev-parse", "HEAD");
    // Over file://, unlike a path, a clone copies only what its branches reach.
    const other = join(repo.root, "other");
    repo.git("clone", "-q", `file://${repo.origin}`, other);
    expect(() => repo.git("-C", other, "cat-file", "-e", head)).toThrow();
    const view = ghPrViewJson({ number: 33, state: "MERGED", headRefOid: head, headRefName: "feat/alpha", mergeCommit: merged });
    const seen = sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [{ stdout: view }]]]);
    // As the command line does before it runs the command.
    readPlansNow(other, { runner: isolatedRunner }, env.now());
    await prMerge(other, ["alpha", "--method", "squash"], { runner: routeGh(seen, isolatedRunner), ...env });
    expect(onRecord(phaseDocPath("alpha", "2")).merges).toEqual([{ number: 33, head, mergedSha: merged, tasks: ["2.3", "2.4", "2.5"] }]);
    for (const { id } of rest) expect(onRecord(phaseDocPath("alpha", id)).merges).toBeUndefined();
  }, 30_000);

  test("work finished after the merge goes out in a second PR of the same branch, once the branch holds the merge", async () => {
    repo = joinedRepo("spec-pr-again-");
    const tree = repo.addWorktree("tree", "feat/alpha");
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw Error("no origin");
    const finish = async (at: number, commit: string, doneAt: string) => {
      const phase = ALPHA_PHASES[at]!;
      await writeRecord(port, () => ({ ops: [{ op: "update", path: phaseDocPath("alpha", phase.id), patch: { tasks: phase.tasks.map((task) => ({ ...task, done: true, doneAt, evidence: `${commit} on origin/feat/alpha` })) } }] }), { validate: validateRecordDoc });
    };
    const work = (file: string) => {
      tree.write(file, "export {};\n");
      tree.commitAll(file);
      return tree.git("rev-parse", "HEAD");
    };
    const env = { now: () => new Date("2026-11-13T00:01:00"), env: {} };
    const head = work("src/one.ts");
    await finish(0, head, "2026-11-12T08:00:00Z");
    const none = sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [{ code: 1, stderr: 'no pull requests found for branch "feat/alpha"' }]], [["gh", "pr", "create"], [{ stdout: "https://github.com/acme/app/pull/33\n" }]]]);
    await prOpen(tree.dir, ["alpha"], { runner: routeGh(none, isolatedRunner), clock: fakeClock(), ...env });
    repo.git("merge", "-q", "--squash", "feat/alpha");
    repo.commitAll("alpha (#33)");
    repo.git("push", "-q", "origin", "main", `${head}:refs/pull/33/head`);
    const view = ghPrViewJson({ number: 33, state: "MERGED", headRefOid: head, headRefName: "feat/alpha", mergeCommit: repo.git("rev-parse", "HEAD"), closedAt: "2026-11-12T10:00:00Z" });
    const open = async () => {
      const stub = sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [{ stdout: view }]], [["gh", "pr", "create"], [{ stdout: "https://github.com/acme/app/pull/34\n" }]]]);
      const line = await prOpen(tree.dir, ["alpha"], { runner: routeGh(stub, isolatedRunner), clock: fakeClock(), ...env });
      return { line, body: stub.calls.find((call) => call[2] === "create")?.at(-1) };
    };

    const later = work("src/two.ts");
    await finish(1, later, "2026-11-12T12:00:00Z");
    expect(await open()).toEqual({ line: "pr open: feat/alpha lacks the merge of PR #33. Place the phase again with trees place alpha 3, then run pr open again", body: undefined });
    expect(onRecord(phaseDocPath("alpha", "2")).merges).toMatchObject([{ number: 33, tasks: ["2.3", "2.4", "2.5"] }]);

    tree.git("fetch", "-q", "origin");
    tree.git("merge", "-q", "--no-edit", "origin/main");
    const second = await open();
    expect(second.line).toContain("PR: #34 opened ready");
    expect(second.body?.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(1);
    expect(onRecord(prDocPath("alpha", "default"))).toMatchObject({ number: 34, state: "open", delivery: { phases: [{ id: "3" }] } });
    expect(onRecord(phaseDocPath("alpha", "2")).merges).toHaveLength(1);
  }, 60_000);

  test("a named group whose first PR has no note of what it carried gets a second PR for the later work alone", async () => {
    const BRANCH = "feat/alpha-pr-a", DOC = prDocPath("alpha", "A");
    const phases = ["Invoices", "Receipts", "Refunds", "Exports"].map((title, at) => phaseDoc({ id: `${at + 1}`, pr: "A", title, tasks: [task({ id: `${at + 1}.1` })] }));
    repo = joinedRepo("spec-pr-named-", phases);
    const tree = repo.addWorktree("tree", BRANCH), port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw Error("no origin");
    const save = (...ops: RecordOp[]) => writeRecord(port, () => ({ ops }), { validate: validateRecordDoc });
    const finish = (id: string, commit: string, doneAt: string) => save({ op: "update", path: phaseDocPath("alpha", id), patch: { tasks: [task({ id: `${id}.1`, done: true, doneAt, evidence: `${commit} on origin/${BRANCH}` })] } });
    const work = (file: string) => {
      tree.write(file, "export {};\n");
      tree.commitAll(file);
      return tree.git("rev-parse", "HEAD");
    };
    const first = work("src/one.ts"), head = work("src/two.ts");
    await finish("1", first, "2026-11-12T08:00:00Z");
    repo.git("merge", "-q", "--squash", head);
    repo.commitAll("alpha (#33)");
    repo.git("push", "-q", "origin", "main", `${head}:refs/pull/33/head`);
    const mergedSha = repo.git("rev-parse", "HEAD"), endedAt = "2026-11-12T10:00:00Z";
    await save({ op: "create", path: DOC, doc: { group: "A", branch: BRANCH, state: "merged", number: 33, headRefOid: head, mergedSha, mergedAt: "2026-11-12" } });
    const view = ghPrViewJson({ number: 33, state: "MERGED", headRefOid: head, headRefName: BRANCH, mergeCommit: mergedSha, closedAt: endedAt, mergedAt: endedAt });
    tree.git("fetch", "-q", "origin");
    tree.git("merge", "-q", "--no-edit", "origin/main");
    // The same day: what the PR carried is ticked at last, at the commit that restarted the branch, and new work is finished.
    await finish("2", tree.git("rev-parse", "HEAD"), "2026-11-12T11:00:00Z");
    // Ticked in time by its clock, and yet in no PR.
    await finish("3", work("src/missed.ts"), "2026-11-12T09:00:00Z");
    await finish("4", work("src/new.ts"), "2026-11-12T12:00:00Z");
    const open = async (run: Runner) => {
      const stub = sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], [["gh", "pr", "view"], [{ stdout: view }]], [["gh", "pr", "create"], [{ stdout: "https://github.com/acme/app/pull/34\n" }]]]);
      const line = await prOpen(tree.dir, ["alpha", "A"], { runner: routeGh(stub, run), clock: fakeClock(), now: () => new Date("2026-11-13T00:01:00"), env: {} });
      const created = stub.calls.find((call) => call[2] === "create");
      return { line, title: created?.[created.indexOf("--title") + 1], body: created?.at(-1) };
    };
    const headUnreadable: Runner = { run: (argv, options) => argv.includes("merge-base") && argv.at(-1) === head ? { code: 128, stdout: "", stderr: "fatal: bad object" } : isolatedRunner.run(argv, options) };
    expect(await open(headUnreadable)).toEqual({ line: `pr open: can't read what PR #33 shipped (${head.slice(0, 7)}). Run pr open again`, title: undefined, body: undefined });
    const second = await open(isolatedRunner);
    expect(second.line).toContain("PR: #34 opened ready");
    expect(second.title).toBe("alpha: Refunds (+1 more)");
    expect(second.body?.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(2);
    expect(onRecord(DOC)).toMatchObject({ number: 34, state: "open", delivery: { phases: [{ id: "3" }, { id: "4" }] } });
    expect(["1", "2", "3", "4"].map((id) => onRecord(phaseDocPath("alpha", id)).merges?.map(({ number }: { number: number }) => number))).toEqual([[33], [33], undefined, undefined]);
    const plans = readPlansNow(repo.dir, { runner: isolatedRunner }, new Date());
    expect(Object.fromEntries(stagesOf("alpha", plans))).toEqual({ 1: "merged", 2: "merged", 3: "built", 4: "built" });
  }, 60_000);
});
