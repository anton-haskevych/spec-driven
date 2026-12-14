import { checkPhaseRelease } from "./release-cases";
import { expect } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { transport } from "./publication-transport";
import { movedTip, publishPrefix } from "./publication-history";
import { questionDocPath } from "../plan/kinds";
import { readPlans } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { runCodexObservation } from "../runtime/codex/observe";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { phaseFixture, type PhaseRunners } from "./shared-phase-fixture";

type Policy = "joined" | "main" | "branch";
const note = "Continue with the original order.\n";
const handoff = ["handoff", "alpha", "1"];

const answerPath = questionDocPath("alpha", "q1");
const file = "docs/specs/alpha/in-flight/phase-1.md";
async function start(repo: TestRepo, runners: PhaseRunners, policy: Policy) {
  const wire = transport(runners.runner);
  const plan = policy === "joined" ? "answered" : policy === "main" ? "file-main" : "branch";
  const f = await phaseFixture(repo, { ...runners, runner: wire.runner }, plan);
  const started = await f.run(["execute", "alpha", "1"], "execute");
  expect(started).toMatchObject({ ok: true, value: { kind: "working" } });
  repo.write("src/work.ts", "new work");
  repo.commitAll("work");
  f.sends.length = 0;
  const forbidden = () => { throw Error("unexpected routine reply"); };
  const run = (turn = "handoff", text = note) => {
    const owner = turn === "first";
    const target = { ...f.target, head: repo.git("rev-parse", "HEAD") };
    const request = owner ? "execute alpha 1" : handoff.join(" ");
    const observed = f.observe(request, turn, turn);
    return runCoordinationRequest([...handoff, "--note", text], undefined, {
      ...observed, target, completed: async id => owner ? forbidden() : id === "first",
      priorApproval: forbidden, matchesQuestion: forbidden, matchesAnswer: forbidden,
    });
  };
  const remote = (ref: string) => repo.git("--git-dir=" + repo.origin, "rev-parse", ref);
  const claim = () => [remote(claimRef("alpha", "1")), readFileSync(join(f.cwd, claimPath), "utf8")];
  return { f, run, remote, claim, ...wire };
}

export type Fixture = Awaited<ReturnType<typeof start>>;

async function receiver(repo: TestRepo, { f, remote }: Fixture, policy: Policy, board?: string) {
  const before = repo.git("ls-remote", "origin");
  const copy = repo.clone("receiver");
  const cwd = realpathSync(copy.dir);
  copy.git("checkout", "-q", f.target.branch);
  expect(copy.git("rev-parse", "HEAD")).toBe(repo.git("rev-parse", "HEAD"));
  expect(readFileSync(join(cwd, "src/work.ts"), "utf8")).toBe("new work");
  const plans = readPlans(gitAt(cwd, f.runner), { fetch: true, now: new Date(), sources: [f.native.own.source] });
  expect(plans.pending).toBe(0);
  if (policy === "joined") {
    expect(remote(RECORD_REF + "^")).toBe(board!);
    expect(plans.joined("alpha")?.phases[0]?.handoff).toMatchObject({
      note, by: f.native.own.id, actor: { ref: f.native.own, host: f.native.holder.host },
    });
  } else {
    expect(copy.git("show", "HEAD:" + file)).toBe(note.trim());
    expect(copy.git("show", "origin/main:" + file)).toBe(policy === "main" ? note.trim() : "Continue here.");
  }
  const id = "independent-receiver";
  const calls: string[] = [];
  const result = await runCodexObservation({ cwd, revision: f.pair.revision, command: ["context", "alpha", "1", "--local"] }, {
    env: { CODEX_THREAD_ID: id }, assets: { root: f.pair.codexRoot, revision: f.pair.revision, version: f.installations[0]!.candidate.version },
    runner: f.runner, asyncRunner: f.asyncRunner, now: () => new Date().toISOString(),
    observe: fixtureObserver({ [id]: nativeThread(id, cwd) }, calls),
  });
  if (!result.ok) throw Error(result.reason);
  expect(calls).toContain("thread/read");
  expect(result.value.split(note.trim())).toHaveLength(2);
  if (board) {
    expect(result.value).toContain("Keep the original order.");
    expect(result.value).toContain("Answered 2026-12-10T16:00:00Z");
    expect(remote(board + ":" + answerPath)).toBe(remote(f.tip + ":" + answerPath));
  }
  expect(repo.git("ls-remote", "origin")).toBe(before);
}

export async function checkPublication(repo: TestRepo, runners: PhaseRunners, policy: Policy) {
  const c = await start(repo, runners, policy);
  const { f, claim, remote, attempts, mode, run } = c;
  const held = claim();
  const main = remote("main");
  const prefix = policy === "joined" ? await publishPrefix(repo, f) : f.target.head;
  mode.next = policy === "main" ? "interrupt" : "rejected";
  const first = await run();
  expect(first).toMatchObject({ ok: false, status: "reconcile" });
  if (policy !== "main" && !first.ok) expect(first.reason).toContain("rejected");
  mode.offline = false;
  const head = repo.git("rev-parse", "HEAD");
  const board = policy === "joined" ? remote(RECORD_REF) : undefined;
  expect(claim()).toEqual(held);
  expect(c.releases).toBeEmpty();
  expect(attempts, JSON.stringify({ first, sends: f.sends, queued: listOutbox(outboxDir(f.native.common)).length })).toHaveLength(1);
  expect((await run("changed", "Other note.\n")).ok).toBeFalse();
  if (policy === "main") expect(remote("main")).not.toBe(main);
  else {
    expect(remote(f.target.branch)).toBe(prefix);
    expect(remote("main")).toBe(main);
    await movedTip(repo, f, attempts, remote, () => run(), board);
    mode.next = "lost";
  }
  await checkPhaseRelease(repo, c, policy, held, board);
  expect(attempts).toHaveLength(policy === "main" ? 1 : 2);
  for (const attempt of attempts) {
    expect(attempt).toContain("--force-with-lease=refs/heads/feat/alpha:" + prefix);
    const specs = [head + ":refs/heads/feat/alpha"];
    if (policy === "main") {
      expect(attempt).toContain("--force-with-lease=refs/heads/main:" + main);
      specs.push(remote("main") + ":refs/heads/main");
    }
    expect(attempt.slice(attempt.indexOf("origin") + 1)).toEqual(specs);
  }
  expect(listOutbox(outboxDir(f.native.common))).toBeEmpty();
  await receiver(repo, c, policy, board);
  expect(f.unexpected).toBeEmpty();
}

export async function checkMissingReply(repo: TestRepo, runners: PhaseRunners) {
  const c = await start(repo, runners, "branch");
  const before = repo.git("ls-remote", "origin");
  const held = c.claim();
  c.mode.next = "absent";
  expect((await c.run("first")).ok).toBeFalse();
  expect(await c.run("again")).toMatchObject({ ok: false, status: "reconcile" });
  expect(c.attempts).toHaveLength(1);
  expect(c.releases).toBeEmpty();
  expect(repo.git("ls-remote", "origin")).toBe(before);
  expect(c.claim()).toEqual(held);
}

export async function checkLostNote(repo: TestRepo, runners: PhaseRunners) {
  const { f, run, mode, claim, remote, attempts, releases } = await start(repo, runners, "joined");
  const held = claim();
  mode.next = "lost-note";
  expect((await run("first")).ok).toBeFalse();
  const board = remote(RECORD_REF);
  const pending = () => listOutbox(outboxDir(f.native.common), [f.native.own.source]);
  expect(pending()).toHaveLength(1);
  expect((await run("wrong", "Another note.\n")).ok).toBeFalse();
  expect(pending()).toHaveLength(1);
  expect(claim()).toEqual(held);
  expect(await run("recover")).toMatchObject({ ok: true, value: { kind: "closed" } });
  expect(pending()).toBeEmpty();
  expect(attempts).toHaveLength(1);
  expect(releases).toHaveLength(1);
  expect(f.sends).toHaveLength(3);
  expect(remote(RECORD_REF + "^")).toBe(board);
}

export async function checkPublishedHead(repo: TestRepo, runners: PhaseRunners) {
  const c = await start(repo, runners, "joined");
  const { f, run, attempts, releases, remote } = c;
  const head = repo.git("rev-parse", "HEAD");
  repo.git("push", "-q", "origin", f.target.branch);
  const tick = ["update", "alpha", "1", "--task", "1.1", "--evidence", "src/work.ts"];
  const port = f.observe("execute alpha 1", "first", "first");
  const target = { ...f.target, head };
  expect(await runCoordinationRequest(tick, undefined, { ...port, target })).toMatchObject({ ok: true, value: { kind: "updated" } });
  f.sends.length = 0;
  const closed = await run("first");
  expect(closed).toMatchObject({ ok: true, value: { kind: "closed" } });
  expect(closed).not.toHaveProperty("value.finalAnswer");
  expect(attempts).toBeEmpty();
  expect(releases).toHaveLength(1);
  expect(remote(f.target.branch)).toBe(head);
  expect(repo.git("--git-dir", repo.origin, "diff", "--name-status", RECORD_REF + "^", RECORD_REF))
    .toBe("D\t" + sessionDocPath(f.native.own));
  await receiver(repo, c, "joined", remote(RECORD_REF + "^"));
}
