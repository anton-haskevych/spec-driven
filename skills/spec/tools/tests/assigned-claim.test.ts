import { expect, test } from "bun:test";
import { takeCommand } from "../commands/take-claim";
import { gitAt } from "../core/git";
import { readPlansAt } from "../plan/read-plans";
import { phaseProgress } from "../crew/worker-progress";
import { joinedCheckout } from "./command-deps";
import { crewInHub } from "./crew-in-hub";
import { seedRecord } from "./fake-record";
import { fakeRemote } from "./fake-remote";
import { joinedDocs, phaseDoc, task } from "./record-factories";

test.each(["reopen", "other task", "checkout", "review"])("the first assigned claim rechecks its producer after push, %s", async change => {
  const f = await crewInHub();
  try {
    const spec = "alpha", phase = "1", branch = "feat/alpha-pr-a";
    const { record, seams, runner } = joinedCheckout(f.tree, [phaseDoc({ pr: "A", needs: ["beta#1"] })]);
    const beta = (open: boolean, other: boolean) => joinedDocs("beta", [
      phaseDoc({ tasks: [task({ done: !open })] }), phaseDoc({ id: "2", tasks: [task({ id: "2.1", done: other })] }),
    ]);
    seedRecord(record, beta(false, false));
    const now = f.deps.now(), { asyncRunner } = f.deps;
    const { run } = runner;
    runner.run = (args, options) => args.join(" ") === "git symbolic-ref --short -q HEAD"
      ? { code: 1, stdout: "", stderr: "" } : args.includes("--show-current") || args.join(" ") === "git rev-parse HEAD" ?
      f.deps.runner.run(args, options) : run(args, options);
    const plans = readPlansAt(f.root, { runner, seams }, now);
    const remote = fakeRemote(), { push } = remote;
    remote.push = (...args) => {
      const result = push(...args);
      if (change === "review") {
        const plan = plans.joined(spec)!;
        seedRecord(record, joinedDocs(spec, plan.phases, { ...plan.spec, stale: "review the changed plan" }));
      }
      seedRecord(record, beta(change === "reopen", true));
      return result;
    };
    const holder = { host: "mac", user: "spec-tests" };
    const assigned = { spec, phase, branch, cwd: f.root, head: change === "checkout" ? "d".repeat(40) : f.git.head, person: holder.user, hasClaimed: false, progress: phaseProgress(plans, spec, phase) };
    const deps = { seams, runner, asyncRunner, now, host: holder.host, env: {}, claudeHome: f.root, assigned };
    const baseStates = new Map([[spec, plans.state({ name: spec, dir: f.root })]]);
    const outcome = await takeCommand(f.root, {
      git: gitAt(f.root, runner), hub: f.crews.hub, project: f.crews.project, remote, claims: [], previous: [], activity: new Map(),
      currentPath: f.root, holder, now, branch, selected: plans.joined(spec),
      context: { baseStates, sessions: { ok: true, value: [] }, unlistedMayRun: false, worktrees: new Set() },
    }, { spec, phase, session: "worker" }, deps);
    expect(remote.refs.size, outcome).toBe(change === "other task" ? 1 : 0);
    expect(f.crews.store.read().claims.length).toBe(remote.refs.size);
    if (change === "review") expect(outcome).toContain("review");
    if (change === "checkout") expect(outcome).toContain("checkout changed");
    if (change === "reopen") expect(outcome).toContain("needs beta#1");
  } finally { f.cleanup(); }
});
