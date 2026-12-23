import { expect, test } from "bun:test";
import { join } from "node:path";
import { planProblem } from "../commands/observe";
import { LOCAL_CODEX } from "../runtime/sessions";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_LAYOUT, RELEASE_LAYOUT } from "../record/layout";
import type { ClaudePairedDeps } from "../runtime/claude/paired-context";
import { routeClaudeObservation } from "../runtime/claude/paired-observation";
import { dispatchClaude } from "../runtime/claude/published-status";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { asyncStubRunner, gitStub } from "./stub-runner";
import { createTree, joinedFiles } from "./tree";

test("ordinary Claude reads and non-observation commands retain their routes, protected reads never fall through", async () => {
  const tree = createTree();
  try {
    const cwd = tree.root;
    const commonDir = join(cwd, ".git");
    tree.write(".git/HEAD", "ref: refs/heads/main\n");
    const runner = gitStub({ commonDir, answers: [[["git", "remote", "get-url", "origin"], { code: 2 }]] });
    const asyncRunner = asyncStubRunner([]);
    const deps: ClaudePairedDeps = {
      capture: { runner, claudeHome: cwd, marketplace: asyncRunner,
        entry: () => ({ cwd, env: {}, main: "/different", argv: [] }) },
      managed: { runner, env: {}, claudeHome: cwd, startDirs: () => new Map(), asyncRunner,
        async connect() { throw Error("unexpected connection"); } },
      codex: { source: LOCAL_CODEX, async request() { throw Error("unexpected catalog read"); } },
    };
    let calls = 0;
    const ordinary = async () => { calls++; return "ordinary"; };
    const observe = (args: string[]) => routeClaudeObservation(cwd, args, ordinary, deps);
    const requests = [["context", "status checkout"], ["context", "checkout 2 status"], ["context", "list ready"],
      ["list", "table"], ["board", "focus", "--who", "Alice Smith"]];
    for (const args of requests) expect(await observe(args)).toBe("ordinary");
    joinedFiles(tree, []);
    const local = ["context", "status alpha 2 --local\n"];
    await expect(observe(local)).rejects.toThrow("snapshot unavailable for alpha");
    tree.write(".git/spec-board/writer-floor.json", "{broken");
    for (const args of [...requests, local, ["context", "list invalid --flag"], ["context", "status", "checkout"]]) {
      await expect(observe(args)).rejects.toThrow("writer protection:");
    }
    expect(calls).toBe(requests.length);
    expect(await observe(["context", "resume checkout 2"])).toBe("ordinary");
    const published = ["context", "status checkout --published"];
    expect(await dispatchClaude(cwd, published, () => observe(published), async () => ({ ok: true, value: "published" }))).toBe("published");
    expect(asyncRunner.calls).toBeEmpty();
  } finally { tree.cleanup(); }
});

test("only supported joined layouts with a complete and unique phase list can be reported", () => {
  const name = "checkout";
  const problem = (layout: number, phases: string[] = ["1"]) => {
    const docs = joinedDocs(name, [phaseDoc()], { layout, phases });
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) });
    return planProblem(plans, [{ name, dir: "/fixture" }]);
  };
  for (let layout = 1; layout <= RELEASE_LAYOUT; layout++) expect(problem(layout)).toBeUndefined();
  expect(problem(RELEASE_LAYOUT + 1)).toContain("unsupported board layout");
  expect(problem(RECORD_LAYOUT, ["1", "1"])).toContain("unreadable board plan");
  expect(problem(RECORD_LAYOUT, ["1", "2"])).toContain("unreadable board plan");
});
