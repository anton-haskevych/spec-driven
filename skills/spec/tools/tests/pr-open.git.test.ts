import { afterEach, describe, expect, test } from "bun:test";
import { prCommand } from "../commands/pr";
import { prOpen } from "../commands/pr/open";
import { gitAt, stateDir } from "../core/git";
import { specStateFrom } from "../core/spec-state";
import type { RunResult, Runner } from "../core/run";
import { newerPlugin } from "./newer-plugin";
import { readEvents } from "../pr/babysit/log";
import { prBody, prTitle } from "../pr/actions/pr-text";
import { pickGroup } from "../pr/groups";
import { fakeClock } from "./fake-clock";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { phasedSpecFiles, prView, type PhaseSketch } from "./pr-factories";
import { routeGh, sequencedRunner } from "./stub-runner";
import { joinedRepo } from "./joined-repo";
import { prDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";

const PHASES: PhaseSketch[] = [
  { id: "1", title: "Invoices", pr: "A", outcome: "Studios send invoices without a spreadsheet. Low risk." },
  { id: "2", title: "Reminders", pr: "B", outcome: "Late payers get one reminder." },
  { id: "3", title: "Receipts", pr: "A" },
];
const URL = "https://github.com/acme/app/pull/921";

function groupOf(phases: readonly PhaseSketch[], name: string) {
  const files = phasedSpecFiles(phases);
  const picked = pickGroup(specStateFrom({ name: "billing", dir: "/x" }, (path) => files[path]), name);
  if (!picked.ok) throw new Error(picked.reason);
  return picked.value;
}

describe("prTitle and prBody", () => {
  test("the body is one bullet per group phase: its Outcome, else its Goal; then the spec folder", () => {
    expect(prBody("docs/specs/billing", groupOf(PHASES, "A"))).toBe(
      "- Studios send invoices without a spreadsheet. Low risk.\n- Build Receipts.\n\nSpec: docs/specs/billing/",
    );
  });

  test("the body names each merge that left files as on the default branch, with all of them", () => {
    const paths = ["a.sql", "b.ts", "c.ts", "d.ts"];
    const body = prBody("docs/specs/billing", groupOf(PHASES, "A"), new Map(), [{ merge: "91125b3900c0ffff", paths }]);
    expect(body).toContain("91125b3900c0 ");
    for (const path of paths) expect(body).toContain(`- \`${path}\``);
  });

  test("the title names the first phase and counts the rest", () => {
    expect(prTitle("billing", groupOf(PHASES, "A"))).toBe("billing: Invoices (+1 more)");
    expect(prTitle("billing", groupOf(PHASES, "B"))).toBe("billing: Reminders");
  });
});

describe("pr open", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());

  function groupTree(branch = "feat/billing-pr-a"): WorkingCopy {
    repo = repoWithOrigin("spec-pr-open-");
    for (const [path, text] of Object.entries({ "CLAUDE.md": "---\nstatus: active\n---\n", ...phasedSpecFiles(PHASES) })) repo.write(`docs/specs/billing/${path}`, text);
    repo.commitAll("spec");
    repo.git("push", "-q", "origin", "main");
    const tree = repo.addWorktree("tree", branch);
    tree.write("src/invoice.ts", "export {};\n");
    tree.commitAll("invoices");
    return tree;
  }

  function gh(replies: Reply[]) {
    const stub = sequencedRunner([[["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]], ...replies]);
    return { stub, runner: routeGh(stub, isolatedRunner) };
  }
  type Reply = [readonly string[], Partial<RunResult>[]];
  const noPr = (): Reply => [["gh", "pr", "view", "feat/billing-pr-a"], [{ code: 1, stderr: 'no pull requests found for branch "feat/billing-pr-a"' }]];
  const created = (): Reply => [["gh", "pr", "create"], [{ stdout: `${URL}\n` }]];
  const open = (dir: string, args: string[], runner: ReturnType<typeof gh>["runner"], clock = fakeClock()) =>
    prOpen(dir, args, { runner, clock, now: () => new Date("2026-10-11T04:06:30Z") });
  const events = (dir: string) => {
    const logDir = stateDir(gitAt(dir, isolatedRunner), "babysit");
    return logDir.ok ? readEvents(logDir.value, 921).events : [];
  };

  test("no PR yet: pushes the group branch, opens it ready with the Outcome body, logs opened", async () => {
    const tree = groupTree();
    const unknown = gh([[["gh", "pr", "view"], [{ code: 1, stderr: "unreachable" }]]]);
    expect(await open(tree.dir, ["billing", "a"], unknown.runner)).toContain("unreachable");
    expect(unknown.stub.calls.some(call => call[2] === "create")).toBeFalse();
    expect(repo.git("ls-remote", "origin", "feat/billing-pr-a")).toBe("");
    const { stub, runner } = gh([noPr(), created()]);
    expect(await open(tree.dir, ["billing", "a"], runner)).toBe(`PR: #921 opened ready · ${URL}`);
    expect(repo.git("ls-remote", "origin", "feat/billing-pr-a")).toContain(tree.git("rev-parse", "HEAD"));
    const create = stub.calls.find((call) => call[2] === "create")!;
    expect(create.slice(0, 9)).toEqual(["gh", "pr", "create", "--base", "main", "--head", "feat/billing-pr-a", "--title", "billing: Invoices (+1 more)"]);
    expect(create[10]).toEndWith("Spec: docs/specs/billing/");
    const head = tree.git("rev-parse", "--short=7", "HEAD");
    expect(events(tree.dir)).toEqual([{ at: "2026-10-11T04:06:30.000Z", event: "opened", sha: head, detail: `ready · head ${head}` }]);
  });

  test.each(["fetch", "push"])("a newer plugin that starts during %s blocks the next outward action", async (step) => {
    using newer = newerPlugin();
    const tree = groupTree();
    const { stub, runner } = gh([noPr(), created()]);
    const racing: Runner = {
      run(argv, options) {
        const result = runner.run(argv, options);
        if (argv[0] === "git" && argv[1] === step) newer.start();
        return result;
      },
    };
    const line = await open(tree.dir, ["billing", "A"], racing);
    const remote = repo.git("ls-remote", "origin", "feat/billing-pr-a");
    if (step === "fetch") expect(remote).toBe("");
    else {
      expect(remote).toContain(tree.git("rev-parse", "HEAD"));
      expect(line).toContain("branch pushed, PR creation stopped");
    }
    expect(stub.calls.some((call) => call[2] === "create")).toBe(false);
    expect(line).toContain("writer protection:");
    expect(events(tree.dir)).toEqual([]);
  });

  test("a newer plugin that starts during CI registration keeps the draft unchanged", async () => {
    const tree = groupTree();
    const draft = prView({ number: 921, isDraft: true, headRefOid: "1a2b3c4d5e", url: URL });
    const { stub, runner } = gh([
      [["gh", "pr", "view"], [{ stdout: JSON.stringify(draft) }]],
      [["gh", "run", "list"], [{ stdout: "[]" }, { stdout: JSON.stringify([{ databaseId: 3787, status: "queued", conclusion: "" }]) }]],
      [["gh", "pr", "ready"], [{}]],
    ]);
    using newer = newerPlugin();
    const clock = fakeClock();
    const sleep = clock.sleep;
    clock.sleep = async (ms) => {
      newer.start();
      await sleep(ms);
    };
    const line = await open(tree.dir, ["billing", "A"], runner, clock);
    expect(stub.calls.some((call) => call[2] === "ready")).toBe(false);
    expect(line).toContain("writer protection: This session runs an older plugin");
    expect(events(tree.dir)).toEqual([]);
  });

  test("--draft opens a draft", async () => {
    const tree = groupTree();
    const { stub, runner } = gh([noPr(), created()]);
    expect(await open(tree.dir, ["billing", "A", "--draft"], runner)).toBe(`PR: #921 opened as a draft · ${URL}`);
    expect(stub.calls.find((call) => call[2] === "create")?.at(-1)).toBe("--draft");
  });

  test("an open, ready PR is reported, never created again", async () => {
    const tree = groupTree();
    const { stub, runner } = gh([[["gh", "pr", "view", "feat/billing-pr-a"], [{ stdout: JSON.stringify(prView({ number: 921, url: URL })) }]]]);
    expect(await open(tree.dir, ["billing", "A"], runner)).toBe(`PR: #921 already open · ${URL}`);
    expect(stub.calls.some((call) => call[2] === "create" || call[2] === "ready")).toBe(false);
  });

  test("an existing draft is marked ready race-safely and the CI start is logged", async () => {
    const tree = groupTree();
    const draft = prView({ number: 921, isDraft: true, headRefOid: "1a2b3c4d5e", url: URL });
    const runs = (ids: number[]) => ({ stdout: JSON.stringify(ids.map((id) => ({ databaseId: id, status: "queued", conclusion: "" }))) });
    const { stub, runner } = gh([
      [["gh", "pr", "view", "feat/billing-pr-a"], [{ stdout: JSON.stringify(draft) }]],
      [["gh", "run", "list", "--commit", "1a2b3c4d5e"], [runs([3787]), runs([3787, 3788])]],
      [["gh", "pr", "ready", "921"], [{}]],
      [["gh", "run", "view"], [{ stdout: JSON.stringify({ jobs: [] }) }]],
    ]);
    expect(await open(tree.dir, ["billing", "A"], runner)).toBe("PR: #921 marked ready · CI started (run 3788)");
    expect(stub.calls.findIndex((call) => call[2] === "ready")).toBeGreaterThan(stub.calls.findIndex((call) => call[2] === "list"));
    expect(events(tree.dir)).toMatchObject([{ event: "ready", sha: "1a2b3c4", detail: "CI started (run 3788)" }]);
  });

  test("CI that skipped itself says to push a new commit", async () => {
    const tree = groupTree();
    const draft = prView({ number: 921, isDraft: true, headRefOid: "1a2b3c4d5e", url: URL });
    const runs = (ids: number[]) => ({ stdout: JSON.stringify(ids.map((id) => ({ databaseId: id, status: "completed", conclusion: "success" }))) });
    const { runner } = gh([
      [["gh", "pr", "view", "feat/billing-pr-a"], [{ stdout: JSON.stringify(draft) }]],
      [["gh", "run", "list"], [runs([3787]), runs([3787, 3788])]],
      [["gh", "pr", "ready"], [{}]],
      [["gh", "run", "view"], [{ stdout: JSON.stringify({ jobs: [{ databaseId: 1, name: "prepare", conclusion: "skipped" }] }) }]],
    ]);
    expect(await open(tree.dir, ["billing", "A"], runner)).toBe("PR: #921 marked ready · CI skipped on 1a2b3c4 — push a new commit");
  });

  test("an existing draft with --draft is reported as is", async () => {
    const tree = groupTree();
    const { runner } = gh([[["gh", "pr", "view", "feat/billing-pr-a"], [{ stdout: JSON.stringify(prView({ number: 921, isDraft: true, url: URL })) }]]]);
    expect(await open(tree.dir, ["billing", "A", "--draft"], runner)).toBe(`PR: #921 already open as a draft · ${URL}`);
  });

  test("refuses from a tree on another branch, before pushing anything", async () => {
    const tree = groupTree("feat/something-else");
    const { stub, runner } = gh([noPr(), created()]);
    expect(await open(tree.dir, ["billing", "A"], runner)).toBe("pr open: this tree is on feat/something-else, not feat/billing-pr-a — run it in that branch's tree");
    expect(repo.git("ls-remote", "origin", "feat/something-else")).toBe("");
    expect(stub.calls.some((call) => call[2] === "create")).toBe(false);
  });

  test("a spec with several groups needs the group named; usage on bad args", async () => {
    const tree = groupTree();
    const { runner } = gh([]);
    expect(await open(tree.dir, ["billing"], runner)).toBe("pr open: billing has PR groups A, B — name one");
    expect(await open(tree.dir, [], runner)).toBe("usage: pr open <spec-name> [<group>] [--draft]");
    expect(await prCommand(tree.dir, ["open", "billing", "A", "B", "C"])).toBe("usage: pr open <spec-name> [<group>] [--draft]");
  });

  test("gh refusing the create is the result line", async () => {
    const tree = groupTree();
    const { runner } = gh([noPr(), [["gh", "pr", "create"], [{ code: 1, stdout: JSON.stringify({ message: "Validation Failed: No commits between main and feat/billing-pr-a" }) }]]]);
    expect(await open(tree.dir, ["billing", "A"], runner)).toBe("pr open: Validation Failed: No commits between main and feat/billing-pr-a");
  });
});

describe("pr open on a joined spec (real git)", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());
  const onRecord = (path: string) => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${path}`));

  test("records the new PR's number, state and head on the group's document", async () => {
    repo = joinedRepo("spec-pr-open-joined-");
    const tree = repo.addWorktree("tree", "feat/alpha");
    tree.write("src/alpha.ts", "export {};\n");
    tree.commitAll("alpha");
    const stub = sequencedRunner([
      [["gh", "api", "repos/{owner}/{repo}"], [{ stdout: "main\n" }]],
      [["gh", "pr", "view", "feat/alpha"], [{ code: 1, stderr: 'no pull requests found for branch "feat/alpha"' }]],
      [["gh", "pr", "create"], [{ stdout: "https://github.com/acme/app/pull/33\n" }]],
    ]);
    const line = await prOpen(tree.dir, ["alpha", "--draft"], { runner: routeGh(stub, isolatedRunner), clock: fakeClock(), now: () => new Date("2026-11-12T10:00:00Z"), env: {} });
    expect(line).toBe("PR: #33 opened as a draft · https://github.com/acme/app/pull/33");
    const head = tree.git("rev-parse", "HEAD");
    expect(onRecord(prDocPath("alpha", "default"))).toEqual({ group: "default", branch: "feat/alpha", state: "draft", number: 33, headRefOid: head, delivery: { number: 33, base: "main", head, phases: [] } });
    const before = repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
    const next = sequencedRunner([[["gh", "pr", "view", "feat/alpha"], [{
      stdout: JSON.stringify(prView({ number: 33, headRefName: "feat/alpha", state: "OPEN", isDraft: false })),
    }]]]);
    using newer = newerPlugin();
    newer.start();
    const stopped = await prOpen(tree.dir, ["alpha"], { runner: routeGh(next, isolatedRunner), clock: fakeClock(), now: () => new Date(), env: {} });
    expect(stopped).toContain("not recorded on the board");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).toBe(before);
  }, 30_000);
});
