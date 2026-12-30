import { expect, test } from "bun:test";
import { scanListedWorkspaces } from "../workspaces/scan";
import { gitAt } from "../core/git";
import type { AsyncRunner } from "../core/run";
import { boardObserver } from "../commands/crew/observe-board";
import { laneWorld } from "./lane-world";
import { lookAtFolders } from "../board/folder-look";
import { stubRunner } from "./stub-runner";
import { valueOf } from "./hub-fixture";

const tree = (name: string) => ({ path: "/w/" + name, head: "topic", branch: "feat/" + name,
  prunable: false, isMain: false, locked: false, detached: false });

test("a named look shares immutable history but reads status independently and reports each incomplete checkout", async () => {
  const history: string[][] = [], statuses: string[][] = [];
  const asyncRunner: AsyncRunner = { async run(args, opts) {
    if (args.includes("status")) {
      statuses.push([...args]);
      if (opts?.cwd === "/w/beta") return { code: 124, stdout: "", stderr: "timed out after 1 ms" };
      return { code: 0, stdout: " M docs/specs/alpha/design.md\0", stderr: "" };
    }
    if (args.includes("diff")) history.push([...args]);
    return { code: 0, stdout: args.includes("merge-base") ? "main" : "", stderr: "" };
  } };
  const trees = [tree("alpha"), tree("beta"), { ...tree("lost"), prunable: true }];
  const request = { git: gitAt("/repo", stubRunner([])), baseSha: "main", names: ["alpha"], started: "all" as const, now: new Date(),
    forceLive: new Set<string>(), thisHost: "here", sessions: [], docs: [], tips: [], trees, asyncRunner };
  const result = valueOf(await lookAtFolders(request));
  expect(result.scans.map(s => s.specs)).toEqual([["alpha"]]);
  expect(result.incomplete).toMatchObject([
    { workspace: { path: "/w/beta" }, kind: "timeout" },
    { workspace: { path: "/w/lost" }, kind: "missing" },
  ]);
  expect(history).toHaveLength(1);
  expect(statuses).toHaveLength(2);
  for (const args of [...history, ...statuses]) {
    const paths = args.slice(args.indexOf("--") + 1);
    expect(paths.some(path => path.includes("docs/specs/alpha"))).toBeTrue();
    expect(paths.every(path => path.includes("docs/specs/alpha"))).toBeTrue();
  }
});

test("concurrent requests share one observation only within scope and after the placement cutoff", async () => {
  const f = laneWorld();
  try {
    const finish = Promise.withResolvers<void>();
    let reads = 0;
    f.deps.observeBoard = async () => {
      reads++;
      await finish.promise;
      return { ok: true, value: f.board() };
    };
    const observe = boardObserver(f.root, f.deps);
    const alpha = () => observe({ readNow: "nothing", spec: "alpha" });
    const first = [alpha(), alpha(), observe({ readNow: "nothing", spec: "beta" })];
    f.later();
    const fresh = observe({ after: f.now(), readNow: "nothing", spec: "alpha" });
    finish.resolve();
    await Promise.all([...first, fresh]);
    expect(reads).toBe(3);
    await alpha();
    expect(reads).toBe(4);
  } finally { f.tree.cleanup(); }
});

test("a board-wide crew still checks a registered checkout without visible spec roots at a known commit", async () => {
  const folder = { ...tree("offline"), locked: true };
  const known = new Map([[folder.path, { head: folder.head, main: "main", mergeBase: folder.head, committed: [] }]]);
  const result = valueOf(await scanListedWorkspaces({
    async run() { return { code: 128, stdout: "", stderr: "cannot access checkout" }; },
  }, "main", new Set(), [folder], { names: [], known }));
  expect(result.incomplete).toMatchObject([{ workspace: folder, kind: "unreadable" }]);
  expect(result.scans).toBeEmpty();
});
