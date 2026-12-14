import { expect } from "bun:test";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCodexObservation } from "../runtime/codex/observe";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { claimPath } from "./claims-managed-fixture";
import type { PhaseBinding } from "../runtime/codex/phase-binding";
import type { TestRepo } from "./git-repo";
import { phaseFixture, type PhaseRunners } from "./shared-phase-fixture";

const path = "docs/specs/alpha/technical.md";
const handoff = ["handoff", "alpha", "1"];
const resume = ["resume", "alpha", "1"];

async function conflict(repo: TestRepo, runners: PhaseRunners, docs: "main" | "branch") {
  const f = await phaseFixture(repo, runners, docs);
  const intro = await f.run(resume, "resume");
  if (!intro.ok || intro.value.kind !== "orientation") throw Error(JSON.stringify(intro));
  const started = await f.run(resume, "confirm", intro.value.finalAnswer);
  expect(started).toMatchObject({ ok: true, value: { kind: "working", plan: docs === "main" ? "joined" : "files" } });
  const marker = readFileSync(f.file + ".installed", "utf8");
  expect(JSON.parse(marker)).toMatchObject({ stage: "ready", turn: "reply" });
  const other = repo.clone("incoming-docs");
  other.write(path, "incoming\n");
  other.commitAll("independent main");
  other.git("push", "-q", "origin", "main");
  repo.write(path, "local\n");
  repo.commitAll("local work");
  const read = await f.native.read();
  if (!read.ok) throw Error(read.reason);
  const inputs = read.value;
  expect(inputs.base.sha).toBe(other.git("rev-parse", "HEAD"));
  const target = { ...f.target, head: repo.git("rev-parse", "HEAD") };
  const observe = (question?: string) => ({
    ...f.observe(handoff.join(" "), question ? "resolve" : "ask", "ask", question),
    target, inputs, matchesAnswer: (answer: string) => answer === "Yes, resolve locally",
  });
  f.sends.length = 0;
  const origin = repo.git("ls-remote", "origin");
  const claim = readFileSync(join(f.cwd, claimPath), "utf8");
  return { f, target, observe, marker, origin, claim };
}

type Conflict = Awaited<ReturnType<typeof conflict>>;

async function status({ f }: Conflict, comparison = true) {
  const { cwd, pair, runner, asyncRunner, network } = f;
  const calls: string[] = [];
  const id = "second-reader";
  const before = network.length;
  const result = await runCodexObservation({ cwd, revision: pair.revision, command: ["status", "alpha", "1", "--local"] }, {
    env: { CODEX_THREAD_ID: id }, assets: { root: pair.codexRoot, revision: pair.revision, version: f.installations[0]!.candidate.version },
    runner, asyncRunner, now: () => new Date().toISOString(),
    observe: fixtureObserver({ [id]: nativeThread(id, cwd) }, calls),
  });
  if (!result.ok) throw Error(result.reason);
  expect(calls).toContain("thread/read");
  expect(network).toHaveLength(before);
  if (comparison) expect(result.value).toContain(path);
  expect(result.value).not.toContain("unrelated.md");
  return result.value;
}

async function ask(c: Conflict) {
  const { f, observe } = c;
  const port = observe();
  const before = f.trace();
  expect((await runCoordinationRequest(["reply", ...handoff], undefined, port)).ok).toBeFalse();
  expect((await runCoordinationRequest(handoff, undefined, observe("unrelated"))).ok).toBeFalse();
  expect(f.trace()).toEqual(before);
  const args = c.target.docs === "branch" ? [...handoff, "--resolution", "incoming\nlocal\n"] : handoff;
  const result = await runCoordinationRequest(args, undefined, observe());
  if (!result.ok || result.value.kind !== "resolution") throw Error(JSON.stringify(result));
  const question = result.value.finalAnswer;
  expect(question).toContain("Yes, resolve locally");
  expect(question).toContain(JSON.stringify("incoming\n"));
  expect(question).toContain(JSON.stringify("local\n"));
  expect(question).toContain(c.target.head);
  expect(question).toContain(f.target.head);
  expect(f.sends).toEqual([]);
  return { args: ["reply", ...args], question };
}

function unchanged(repo: TestRepo, c: Conflict) {
  const { f, origin, marker, claim, target } = c;
  expect(repo.git("ls-remote", "origin")).toBe(origin);
  expect(readFileSync(f.file + ".installed", "utf8")).toBe(marker);
  expect(readFileSync(join(f.cwd, claimPath), "utf8")).toBe(claim);
  expect(repo.git("rev-parse", "HEAD")).toBe(target.head);
  expect(repo.git("write-tree")).toBe(repo.git("rev-parse", target.head + "^{tree}"));
  expect(f.sends).toEqual([]);
  expect(f.unexpected).toEqual([]);
}

export async function checkHandoffConflict(repo: TestRepo, runners: PhaseRunners, docs: "main" | "branch") {
  const c = await conflict(repo, runners, docs);
  const { args, question } = await ask(c);
  expect(await status(c)).not.toContain("Local resolution");
  const reply = () => c.observe(question);
  const confirmed = await runCoordinationRequest(args, undefined, reply());
  if (!confirmed.ok || confirmed.value.kind !== "resolved-local") throw Error(JSON.stringify(confirmed));
  const { commit, ref } = confirmed.value;
  expect(repo.git("rev-parse", ref)).toBe(commit);
  expect(repo.git("show", commit + ":" + path)).toBe(docs === "main" ? "local" : "incoming\nlocal");
  expect(repo.git("ls-tree", commit, "src/alpha.ts") !== "").toBe(docs === "branch");
  expect((await runCoordinationRequest(args, undefined, reply())).ok).toBeFalse();
  repo.write("docs/specs/other/unrelated.md", "unrelated");
  expect(await status(c)).toContain(commit);
  expect(repo.git("rev-parse", ref)).toBe(commit);
  expect(readFileSync(join(c.f.cwd, path), "utf8")).toBe("local\n");
  unchanged(repo, c);
}

type Decision = Awaited<ReturnType<typeof ask>>;

async function refusedReplies(c: Conflict, decision: Decision) {
  const { args, question } = decision;
  const { f, observe } = c;
  const reply = () => observe(question);
  for (const change of [
    { replyTo: "intervening" }, { env: { CODEX_THREAD_ID: "someone-else" } },
    { matchesRequest: () => false }, { completed: async () => false },
    { matchesQuestion: () => false }, { matchesAnswer: (answer: string) => answer === "Yes, publish and hand off" },
  ]) expect((await runCoordinationRequest(args, undefined, { ...reply(), ...change })).ok).toBeFalse();
  expect((await runCoordinationRequest([...args, "--resolution", "changed"], undefined, reply())).ok).toBeFalse();
  const marker = f.file + ".installed";
  unlinkSync(marker);
  try { expect((await runCoordinationRequest(args, undefined, reply())).ok).toBeFalse(); }
  finally { writeFileSync(marker, c.marker); }
}

async function lateChange(c: Conflict, decision: Decision, change: (turn: PhaseBinding) => void) {
  const { f, observe } = c;
  const original = f.runner.run;
  const turn = observe(decision.question);
  let changed = false;
  f.runner.run = (argv, options) => {
    const result = original(argv, options);
    if (!changed && argv.includes("commit-tree") && argv.some(a => a.startsWith("docs(spec): resolve "))) {
      changed = true;
      change(turn);
    }
    return result;
  };
  try {
    const outcome = await runCoordinationRequest(decision.args, undefined, turn);
    expect(changed).toBeTrue();
    expect(outcome.ok).toBeFalse();
    expect(await status(c)).not.toContain("Local resolution");
  } finally { f.runner.run = original; }
}

async function lostReply(c: Conflict, decision: Decision) {
  const { f, observe } = c;
  const original = f.runner.run;
  let writes = 0;
  f.runner.run = (argv, options) => {
    const result = original(argv, options);
    if (argv.includes("update-ref") && options?.stdin?.includes("create refs/spec-driven/resolutions/")) {
      writes++;
      return { ...result, code: 1, stderr: "lost acknowledgement" };
    }
    return result;
  };
  try {
    const outcome = await runCoordinationRequest(decision.args, undefined, observe(decision.question));
    expect(outcome).toMatchObject({ ok: false, status: "reconcile" });
    expect(writes).toBe(1);
  } finally { f.runner.run = original; }
}

export async function checkInterruptedResolution(repo: TestRepo, runners: PhaseRunners) {
  const c = await conflict(repo, runners, "main");
  const decision = await ask(c);
  await refusedReplies(c, decision);
  const file = join(c.f.cwd, path);
  const edit = readFileSync(file);
  await lateChange(c, decision, () => repo.write(path, "late independent edit"));
  expect(readFileSync(file, "utf8")).toBe("late independent edit");
  writeFileSync(file, edit);
  await lateChange(c, decision, () => unlinkSync(file));
  expect(existsSync(file)).toBeFalse();
  writeFileSync(file, edit);
  await lateChange(c, decision, turn => { turn.matchesAnswer = () => false; });
  await lateChange(c, decision, () => { c.f.f.selectionIds.codex = "steered"; });
  unchanged(repo, c);
  await lostReply(c, decision);
  const commit = repo.git("for-each-ref", "--format=%(objectname)", "refs/spec-driven/resolutions/");
  expect(commit).toMatch(/^[0-9a-f]{40}$/);
  expect(await status(c)).toContain(commit);
  repo.git("symbolic-ref", "-d", "refs/remotes/origin/HEAD");
  const uncached = await status(c, false);
  expect(uncached).toContain(commit);
  expect(uncached).toContain("comparison unavailable");
  unchanged(repo, c);
}

export async function checkMovedTips(repo: TestRepo, runners: PhaseRunners) {
  const c = await conflict(repo, runners, "main");
  const decision = await ask(c);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const branch = "refs/heads/" + c.target.branch;
  const main = remote("rev-parse", "main");
  const previous = remote("rev-parse", "main^");
  await lateChange(c, decision, () => remote("update-ref", "refs/heads/main", previous, main));
  expect(remote("rev-parse", "main")).toBe(previous);
  remote("update-ref", "refs/heads/main", main, previous);
  await lateChange(c, decision, () => remote("update-ref", "-d", branch, c.f.target.head));
  expect(remote("for-each-ref", "--format=%(objectname)", branch)).toBe("");
  remote("update-ref", branch, c.f.target.head, "");
  await lateChange(c, decision, () => repo.git("update-ref", branch, c.f.target.head, c.target.head));
  expect(repo.git("rev-parse", "HEAD")).toBe(c.f.target.head);
  expect(readFileSync(join(c.f.cwd, path), "utf8")).toBe("local\n");
  expect(repo.git("write-tree")).toBe(repo.git("rev-parse", c.target.head + "^{tree}"));
  expect(repo.git("ls-remote", "origin")).toBe(c.origin);
  expect(readFileSync(join(c.f.cwd, claimPath), "utf8")).toBe(c.claim);
  expect(c.f.sends).toEqual([]);
  expect(c.f.unexpected).toEqual([]);
}
