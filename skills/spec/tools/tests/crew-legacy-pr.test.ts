import { liveSession } from "./factories";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { closeOut } from "../crew/close-out-run";
import { closeOutLaunched } from "../commands/crew/tick-close";
import { planSourceOf } from "../plan/read-plans";
import { prDocPath } from "../plan/kinds";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc } from "./record-factories";
import { agent, crewTree, tickPorts } from "./crew-tick-fast";
import { worker } from "./crew-native-fixture";
import { gitStub } from "./stub-runner";
import { parseRunFile } from "../crew/run-state";
import { finishRetirement } from "../crew/retirement";

test("a merged PR retires an older held babysitter once after independent claim release and shutdown", () => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    const entry = { id: "codex-worker", title: "alpha babysit A", at: "then" };
    const saved = readFileSync(tree.run({ spec: "alpha", launched: [entry] }), "utf8");
    const head = "a".repeat(40);
    const branch = "feat/alpha-pr-a";
    const handle = worker(cwd);
    Object.assign(handle.reservation, { repository: common, target: { kind: "babysit", spec: "alpha", id: "A" },
      checkout: { head, branch, hold: true } });
    const original = structuredClone(handle);
    const claim = { spec: "alpha", phase: "pr-A", sessionId: entry.id, workspace: cwd, branch, claimedAt: "then" };
    const job = { ...agent(entry.id, "done", entry.title), sessionId: "worker", cwd };
    const { fake, calls } = tickPorts({}, [job]);
    function observe({ local = false, remote = "", live = true, tip = head, active = false, text = saved, dirty = "" } = {}) {
      const plans = planSourceOf({ kind: "read", live, view: viewOf({
        ...joinedDocs("alpha", [phaseDoc({ pr: "A" })], { layout: 4 }),
        [prDocPath("alpha", "A")]: prDoc({ branch, state: "merged", number: 32, headRefOid: head, mergedSha: "b".repeat(40) }),
      }) });
      expect(plans.prs("alpha")?.[0]?.state).toBe("merged");
      const runner = gitStub({ commonDir: common, branch, head: tip, answers: [
        [["git", "ls-remote", "origin", "refs/spec-claims/alpha/pr-A"], { stdout: remote }],
        [["git", "merge-base", "--is-ancestor", head, "HEAD"], {}],
        [["git", "status", "--porcelain"], { stdout: dirty }],
      ] });
      const report = { done: [], forYou: [] };
      const passed = closeOutLaunched({ launched: parseRunFile(text).launched, agents: [job], at: "now", report,
        world: { plans, sessions: { ok: true, value: active ? [liveSession({ sessionId: "other", cwd, status: "busy" })] : [] },
          states: new Map(), layouts: new Map(), ready: [], claims: local ? [{ claim, status: "live" }] : [],
          verified: new Map([[entry.id, { state: "owned", handle }]]) },
        ports: { ...fake, overseen: () => ({ ok: true, value: [] }), closeOut: (entry, agents, world) => closeOut(entry, { ...world, agents, runner, report: () => "Stopped" }) } });
      return { passed, reason: report.forYou.join(" ") };
    }
    expect(observe({ local: true }).reason).toContain("pr-A");
    for (const fault of [{ remote: "still held" }, { live: false }, { tip: "c".repeat(40) }, { active: true }, { dirty: "?? work" }]) {
      const result = observe(fault);
      expect(result.passed).toEqual([]);
      expect(result.reason).toContain("held");
    }
    const { passed } = observe();
    expect(passed).toHaveLength(1);
    expect(passed[0]?.outcome.publication?.head).toBe(head);
    const text = finishRetirement(saved, passed[0]!.outcome);
    expect(observe({ text }).passed).toEqual([]);
    expect(handle).toEqual(original);
    expect(calls).toEqual({ stopped: [], launched: [] });
  } finally { tree.cleanup(); }
});
