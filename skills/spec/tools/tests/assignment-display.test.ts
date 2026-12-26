import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import { projectCrews } from "../crew/project-crews";
import type { Worker } from "../crew/rules/crews";
import { readAssignments } from "../plan/revision/assignments";
import { gitAt } from "../core/git";
import { putClaim } from "./claims-in-hub";
import { fakeCheckout, joinDeps } from "./command-deps";
import { claim } from "./factories";
import { seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { createTree, joinedFiles, withSettings } from "./tree";

const thread = "abcd1234-0000-4000-8000-000000000001";
test("plan show combines only an exact local worker and claim, keeping both preview versions", async () => {
  using home = hubFolder();
  const tree = createTree(), before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  try {
    withSettings(tree);
    tree.write(".git/HEAD", "");
    const root = realpathSync(tree.root);
    const checkout = fakeCheckout({ commonDir: join(root, ".git"), answers: [
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { code: 1 }],
      [["git", "remote"], { stdout: "" }],
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }],
    ] });
    const phases = ["1","2","3"].map(id => phaseDoc({ id }));
    joinedFiles(tree, phases);
    seedRecord(checkout.record, joinedDocs("alpha", phases));
    const hub = home.open(), { project, store } = valueOf(projectCrews(hub, root, checkout.runner, Date.now));
    const session = "codex-" + thread, sha = "a".repeat(40);
    const worker: Worker = { id: "worker", project, host: "codex", spec: "alpha", target: "1", kind: "execute",
      state: "started", session, madeAt: 1, title: "alpha execute 1", launch: { person: "spec-tests" } };
    valueOf(store.change(all => ({ ok: true, value: { ...all, workers: [worker, { ...worker, id: "other", target: "3" }] } })));
    putClaim(hub, project, claim({ sessionId: session }), { sha });
    putClaim(hub, project, claim({ sessionId: "codex-legacy", phase: "2" }));
    putClaim(hub, project, claim({ sessionId: session, phase: "3" }), { host: "elsewhere" });
    const show = await planCommand(root, ["show", "alpha", "--json"], joinDeps(checkout));
    const shown = JSON.parse(show).phases;
    expect(shown[0].assignments).toEqual([expect.stringContaining("Codex")]);
    expect(shown[0].assignments[0]).toContain("spec-tests@" + hostname());
    expect(shown[1].assignments).toEqual([expect.stringContaining("Claude Code")]);
    expect(shown[2].assignments).toHaveLength(2);
    const preview = readAssignments(gitAt(root, checkout.runner), "origin").rows.filter(r => r.phase === "1");
    expect(preview).toEqual([
      { spec: "alpha", phase: "1", version: "worker", holder: "alpha execute 1 (started)" },
      { spec: "alpha", phase: "1", version: sha, holder: '["claude","claude-code","' + session + '"] at spec-tests@' + hostname() },
    ]);
  } finally {
    process.env.SPEC_HUB = before;
    tree.cleanup();
  }
});
