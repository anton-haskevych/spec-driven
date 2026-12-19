import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { check } from "./pr-factories";
import { summarizeChecks } from "../pr/checks/checks";
import { delivered } from "../crew/completion";
import { attemptClaim, loadClaims, releaseClaims } from "../claims/store";
import { closeOut } from "../crew/close-out-run";
import { phaseProgress } from "../crew/worker-progress";
import type { WorkerHandle } from "../crew/worker-ownership";
import { armPickup, attemptFile, beforePickup, recordPickup, refusedPickup } from "../crew/pickup-evidence";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { withWorkspaceLease } from "../workspaces/coordination";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";
import { LOCAL_CODEX } from "../runtime/sessions";
import { crewTree, agent, env, tickPorts } from "./crew-tick-fast";
import { gitStub } from "./stub-runner";
import { crewTick } from "../commands/crew/tick";
import { specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { fastCrewDeps } from "./crew-fake-deps";

const head = "a".repeat(40);

function assignment(repository: string, cwd: string): WorkerHandle {
  return { turn: "assigned", session: { id: "worker", source: LOCAL_CODEX }, reservation: {
    repository, cwd, launchKey: "original", machine: "mac", generation: "one", user: "me", slot: 1,
    source: LOCAL_CODEX, run: "run-alpha.md", revision: "sha256:" + head + "a".repeat(24),
    checkout: { branch: "lane", head, hold: false }, target: { kind: "execute", spec: "alpha", id: "1a" },
  } };
}

test("native admission is consumed before dispatch and a copied receipt cannot restore it", async () => {
  const tree = crewTree();
  try {
    tree.run({ spec: "alpha" });
    const cwd = realpathSync(tree.root);
    const { runner } = fastCrewDeps(cwd);
    const r = assignment(join(cwd, ".git"), cwd).reservation;
    const checkout = r.checkout!;
    checkout.progress = "e".repeat(64);
    checkout.bootstrap = "b".repeat(64);
    expect(beforePickup(r)).toBeFalse();
    checkout.admission = armPickup(r);
    const file = attemptFile(r);
    const pending = readFileSync(file);
    expect(beforePickup(r)).toBeTrue();
    expect(beforePickup({ ...r, launchKey: "replacement" })).toBeFalse();
    const dispatch = () => dispatchLegacy(cwd, ["claim", "take", "alpha", "1a"], runner, async () => {
      expect(beforePickup(r)).toBeFalse();
      throw Error("lost claim response");
    }, { effect: r });
    await expect(dispatch()).rejects.toThrow("lost claim response");
    recordPickup(r, "refused");
    expect(refusedPickup(r)).toBeFalse();
    unlinkSync(file);
    expect(beforePickup(r)).toBeFalse();
    recordPickup(r, "refused");
    expect(refusedPickup(r)).toBeFalse();
    writeFileSync(file, pending);
    expect(beforePickup(r)).toBeFalse();
  } finally { tree.cleanup(); }
});

test("a later pickup refusal cannot erase an earlier claim attempt and release", async () => {
  const tree = crewTree();
  try {
    tree.run({ spec: "alpha" });
    const cwd = realpathSync(tree.root);
    const { runner } = fastCrewDeps(cwd);
    const r = assignment(join(cwd, ".git"), cwd).reservation;
    r.checkout!.progress = "e".repeat(64);
    const pickup = { reservation: r, overlap: { scope: "test", permits: () => false }, current: () => true };
    const command = (args: string[], run = async () => "ok") => dispatchLegacy(cwd, args, runner, run, pickup);
    const refused = () => withWorkspaceLease(cwd, runner, async () => {
      await expect(command(["context", "execute", "alpha", "1a"])).rejects.toThrow("before dispatch");
      return { ok: true, value: true };
    });
    expect((await refused()).ok).toBeTrue();
    expect(refusedPickup(r)).toBeTrue();
    expect(refusedPickup({ ...r, launchKey: "replacement" })).toBeFalse();
    const claims = join(r.repository, "spec-board", "claims");
    const claim = { spec: "alpha", phase: "1a", sessionId: "worker", workspace: cwd, claimedAt: new Date().toISOString() };
    await command(["claim", "take", "alpha", "1a"], async () => {
      expect(refusedPickup(r)).toBeFalse();
      expect(attemptClaim(claims, claim, () => false).outcome.kind).toBe("taken");
      return "taken";
    });
    await command(["claim", "release", "alpha", "1a"], async () => {
      expect(releaseClaims(claims, "worker", "alpha", "1a")).toEqual([claim]);
      return "released";
    });
    expect(loadClaims(claims).claims).toBeEmpty();
    expect((await refused()).ok).toBeTrue();
    expect(refusedPickup(r)).toBeFalse();
  } finally { tree.cleanup(); }
});

test("1a needs an untouched checkout, unchanged published phase and clear ownership", () => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    tree.run({ spec: "alpha" });
    const handle = assignment(common, cwd);
    const entry = { title: "alpha execute 1a", id: "codex-worker", at: "then" };
    const job = { ...agent(entry.id, "done", entry.title), sessionId: "worker", cwd };
    const docs = (done: boolean) => joinedDocs("alpha", [phaseDoc({ id: "1a", tasks: [task({ id: "1a.1", done })] })]);
    function inspect({ dirty = "", remote = "", done = false, live = true, tip = head, sessionId = "worker" } = {}) {
      const plans = planSourceOf({ kind: "read", live, view: viewOf(docs(done)) });
      const runner = gitStub({ commonDir: common, branch: "lane", head: tip, answers: [
        [["git", "ls-remote", "origin", "refs/spec-claims/alpha/1a"], { stdout: remote }],
        [["git", "ls-remote", "origin", "refs/heads/lane"], { stdout: "" }],
        [["git", "rev-list", "--no-merges", "HEAD", "--not", "--remotes=origin"], { stdout: "" }],
        [["git", "status", "--porcelain"], { stdout: dirty }],
      ] });
      return closeOut(entry, { plans, runner, agents: [{ ...job, sessionId }], claims: [], report: () => "pickup refused",
        verified: new Map([[entry.id, { state: "owned", handle }]]) });
    }
    handle.reservation.checkout!.progress = phaseProgress(planSourceOf({ kind: "read", live: true, view: viewOf(docs(false)) }), "alpha", "1a");
    recordPickup(handle.reservation, "refused");
    expect(inspect()).toMatchObject({ kind: "ok", failedStart: true });
    for (const change of [{ sessionId: "replacement" }, { dirty: "?? work" }, { remote: "taken" }, { live: false }, { done: true }, { tip: "b".repeat(40) }])
      expect(inspect(change)?.kind).toBe("missing");
    const claims = join(common, "spec-board", "claims");
    const replacement = { spec: "alpha", phase: "1a", sessionId: "other", workspace: cwd, claimedAt: new Date().toISOString() };
    expect(attemptClaim(claims, replacement, () => false).outcome.kind).toBe("taken");
    expect(inspect()?.kind).toBe("missing");
    expect(loadClaims(claims).claims).toEqual([replacement]);
  } finally { tree.cleanup(); }
});

test.each([3, 4])("8b after %i tasks resumes only published work with approval still open", async count => {
  const tree = crewTree();
  try {
    const title = "alpha execute 8b";
    tree.run({ spec: "alpha", launched: [{ id: "j1", title, at: "then" }] });
    const tasks = ["8b.1", "8b.2", "8b.5", "9.1", "8b.3", "8b.4", "8b.6"].map((id, i) =>
      task({ id, done: i < count, gate: id === "8b.4", ...(i < count && { evidence: head }) }));
    const phase = phaseDoc({ id: "8b", tasks, handoff: { by: "j1", at: "2026-12-17T20:00:00Z", note: "Resume caller" } });
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", [phase])) });
    const { node, state } = specFixture("alpha", { phases: [phaseState({ id: "8b" })] });
    const report = "Crew: needs you 0 · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
    const { fake, calls } = tickPorts({ plans, nodes: new Map([["alpha", node]]), states: new Map([["alpha", state]]) },
      [agent("j1", "done", title)], { j1: count === 3 ? { kind: "ok", report, repeat: true }
        : { kind: "ok", report: "stopped before claim", failedStart: true } });
    const tick = (...args: string[]) => crewTick(tree.root, ["--spec", "alpha", ...args], fastCrewDeps(tree.root, { env }), fake);
    await tick("--no-launch");
    const live = plans.record;
    plans.record = { kind: "read", live: false, view: viewOf(joinedDocs("alpha", [phase])) };
    await tick();
    expect(calls.launched).toBeEmpty();
    plans.record = live;
    await tick();
    expect(calls.launched).toEqual(["alpha 8b"]);
    expect(plans.joined("alpha")?.phases[0]?.tasks).toEqual(tasks);
  } finally { tree.cleanup(); }
});

test("review delivery needs green checks on the recorded held head", () => {
  const doc = prDoc({ state: "open", number: 5, branch: "feat/alpha", headRefOid: head });
  const row = { number: 5, branch: doc.branch, url: "url", draft: false, state: "OPEN" as const, headRefOid: head,
    labels: ["hold-for-review"], checks: summarizeChecks([check()], []) };
  expect(delivered(doc, [row])).toBeTrue();
  for (const change of [{ headRefOid: "b".repeat(40) }, { checks: undefined }, { labels: [] },
    { checks: summarizeChecks([check({ bucket: "fail" })], []) }])
    expect(delivered(doc, [{ ...row, ...change }])).toBeFalse();
  expect(delivered(doc, [row], "auto")).toBeFalse();
});
