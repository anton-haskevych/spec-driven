import { afterEach, expect, test } from "bun:test";
import { aboutTheBranch } from "../commands/claim-branch";
import { blockedThere } from "../commands/crew/cloud-objection";
import { cloudSteps } from "../commands/crew/cloud-steps";
import { phaseBranchOf } from "../commands/crew/in-its-name";
import { gitAt } from "../core/git";
import { cloudLaunch } from "../crew/actions/launch-cloud";
import { push } from "../crew/land-cloud";
import { projectCrews } from "../crew/project-crews";
import type { AfterMerge } from "../pr/after-merge";
import { crewDepsOn } from "./crew-fake-deps";
import { worker } from "./crew-native-fixture";
import { phaseState } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import { storeMergedPull } from "./merged-pull";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

// A cloud worker's commit is not what its folder has open.
const BRANCH = "feat/alpha", FOLDER = "/trees/alpha";

function pushFrom(withMerge: string, commit?: string) {
  using home = hubFolder();
  const hub = home.open(), runner = stubRunner([
    [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }],
    [["git", "symbolic-ref", "--short", "-q", "HEAD"], { stdout: BRANCH }],
    [["git", "rev-parse", "HEAD"], { stdout: "HEAD" }],
    [["git", "rev-list", "--count"], { stdout: "1" }],
    [["git", "cat-file", "-e", "merge^{commit}"], {}],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "merge", withMerge], {}],
  ]);
  storeMergedPull(hub, "crm", BRANCH, "merge");
  const at = phaseBranchOf({ hub, project: "crm" }, crewDepsOn(runner), { ...worker(FOLDER), branch: BRANCH }, FOLDER);
  return push(gitAt(FOLDER, runner), { ...at, gate: (_, leaving) => ({ reason: `would send ${leaving}` }) }, commit);
}

test("a merged branch takes the commit that has the merge, whatever its folder is at", () => {
  const merged = { kind: "waits", reason: `PR #7 of ${BRANCH} is merged` } as const;
  expect([pushFrom("tip", "tip"), pushFrom("HEAD")]).toMatchObject([{ reason: expect.stringContaining("would send tip") }, { reason: expect.stringContaining("would send HEAD") }]);
  expect([pushFrom("HEAD", "tip"), pushFrom("tip")]).toEqual([merged, merged]);
});

let tree: Tree | undefined;
afterEach(() => { tree?.cleanup(); tree = undefined; });

// A spec in files whose only branch is BRANCH. Its PR #7 is merged, and the folder has that merge or lacks it.
function project(has: "the merge" | "no merge") {
  tree = createTree("cloud-merged-");
  tree.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
  tree.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — One → `phases/phase-1.md`\n");
  tree.write("docs/specs/alpha/phases/phase-1.md", "---\nneeds: []\n---\n- [ ] item\n");
  const root = tree.root, home = hubFolder(), deps = crewDepsOn(stubRunner([
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: root + "/.git" }],
    [["git", "remote", "get-url", "origin"], { stdout: "git@example.com:crm.git" }],
    [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }],
    [["git", "cat-file", "-e", "merge^{commit}"], {}],
    ...(has === "the merge" ? [[["git", "--no-replace-objects", "merge-base", "--is-ancestor", "merge", "HEAD"], {}] as const] : []),
  ]));
  const crews = valueOf(projectCrews(home.open(), root, deps.runner, Date.now));
  storeMergedPull(crews.hub, crews.project, BRANCH, "merge");
  return { home, root, deps, crews };
}

test("a cloud start goes ahead on a merged branch that can start again, and on no other one", () => {
  const { home, root, deps, crews } = project("no merge");
  using _ = home;
  const asks = (branch: string) => blockedThere(root, crews, deps, { spec: "alpha", target: "1", branch }, phaseState({ id: "1", liveTasks: { record: "1", lines: ["build"], prose: "work" } }));
  expect(asks(BRANCH)).toBeUndefined();
  storeMergedPull(crews.hub, crews.project, "feat/other", "merge");
  expect(asks("feat/other")).toBe("PR #7 of feat/other is merged");
});

test("the folder starts again before a cloud worker's claim, and one that couldn't is tried once more without leaving a claim", async () => {
  const line = "Not up to date: PR #7 is merged, and origin/main could not be read (offline).";
  for (const has of ["the merge", "no merge"] as const) {
    const { home, root, deps, crews } = project(has), did: string[] = [], place = { cwd: root, branch: BRANCH, launch: { revision: "1" } };
    using _ = home;
    const steps = cloudSteps({ crews, root, deps, mainFolder: () => root, toldTo: () => ({ hold: false, notes: [] }), objection: async () => undefined,
      lacks: () => line, folder: async () => { did.push("folder"); return { ok: true, value: place }; } });
    const started = await cloudLaunch({ ...steps, claim: async () => { did.push("claim"); return { ok: true, value: undefined }; }, publish: async () => { did.push("send"); return { ok: true, value: "sent" }; } }, () => 1)
      .place({ ...worker(root), spec: "alpha", target: "1", cloud: { branch: "cloud/alpha" } });
    if (has === "the merge") expect({ did, started }).toMatchObject({ did: ["folder", "claim", "send"], started: { ok: true, value: { cloud: { base: "sent" } } } });
    else expect({ did, started }).toMatchObject({ did: ["folder"], started: { ok: false, reason: line, interrupted: place } });
  }
});

test("a claim on a merged branch says where the work goes on, and to place the phase again only where that helps", () => {
  using home = hubFolder();
  const hub = home.open(), runner = stubRunner([[["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }], [["git", "symbolic-ref", "--short", "-q", "HEAD"], { stdout: BRANCH }]]);
  storeMergedPull(hub, "crm", BRANCH, "merge");
  const says = (after: AfterMerge) => aboutTheBranch("/crm", runner, "claim: took it", { hub, project: "crm", view: undefined, afterMerge: () => after });
  expect(says({ kind: "starts again" })).toContain("is merged. Place the phase again");
  const others = [says({ kind: "next crew branch" }), says({ kind: "elsewhere", branch: "feat/b" }), says({ kind: "over" })];
  expect(others).toEqual([expect.stringContaining("the crew goes on"), expect.stringContaining("goes on at feat/b"), expect.stringContaining("Don't commit here")]);
  expect(others.join()).not.toContain("lace the phase again");
});
