import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { gitAt } from "../../core/git";
import type { Runner } from "../../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../../plan/kinds";
import { RECORD_REF } from "../../record/layout";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { reconcileAttempt } from "../../record/replay";
import { writeRecord } from "../../record/write";
import { applyBoardDecision } from "../../runtime/codex/board-decision";
import { sessionDocPath } from "../../sessions/session-doc";
import { approved, decisionDeps, denied, owner } from "../board-decision-fixture";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "../git-repo";
import { seedBoardAction } from "./board-action-proof";

const spec = specDocPath("alpha");
const replay = { ...owner, action: "replay", n: 1 } as const;
const approve = async () => approved;

function setup(repo: TestRepo, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const port = gitRecordPort(gitAt(cwd, runner));
  assert(port);
  const deps = decisionDeps(cwd, port);
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const doc = (path: string) => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const queue = () => listOutbox(outboxDir(deps.common), deps.boardSession.sources);
  const stamp = sessionDocPath(deps.facts.ref);
  const pin = (planVersion = 2) => ({ planVersion, generation: deps.generation, expectedTip: tip() });
  deps.verifySource = scope => scope.cwd === cwd && scope.generation === deps.generation
    && repo.git("branch", "--show-current") === scope.facts.branch ? approved : denied;
  return { deps, port, origin, tip, doc, queue, pin, stamp };
}

type Fixture = ReturnType<typeof setup>;

async function batch({ deps, tip, origin, doc, pin, stamp }: Fixture) {
  const prior = pin(1);
  const request = { action: "phase" as const, spec: "alpha", args: ["phase", "task", "alpha", "1", "--add", "Build", "--add", "Review"] };
  const first = await applyBoardDecision(prior, request, approve, deps);
  assert.equal(first.kind, "landed", JSON.stringify(first));
  const sha = tip();
  assert.equal(origin("rev-parse", sha + "^"), prior.expectedTip);
  const path = phaseDocPath("alpha", "1");
  assert.deepEqual(origin("diff", "--name-only", prior.expectedTip, sha).split("\n").sort(), [spec, path, stamp].sort());
  assert.equal(doc(spec).planVersion, 2);
  assert.deepEqual(doc(path).tasks.slice(1), [
    { id: "1.2", text: "Build", done: false }, { id: "1.3", text: "Review", done: false },
  ]);
  assert.partialDeepStrictEqual(doc(stamp), { ref: deps.facts.ref, planVersion: 2 });
  assert.equal((await applyBoardDecision(prior, request, approve, deps)).kind, "refused");
  assert.equal(tip(), sha);
  return sha;
}

async function compete(port: RecordPort, patch: Record<string, string>) {
  const result = await writeRecord(port, () => ({ ops: [{ op: "update", path: spec, patch }] }), { validate: validateRecordDoc });
  assert.equal(result.kind, "landed");
  return result.tip;
}

async function interrupted(f: Fixture) {
  const { deps, queue, pin, port } = f;
  const offline: RecordPort = { ...port, push: () => ({ kind: "offline", reason: "disconnected" }) };
  const queued = await applyBoardDecision(pin(), owner, approve, { ...deps, port: offline });
  assert.equal(queued.kind, "queued");
  const [entry] = queue();
  assert(entry?.attempt);
  assert.deepEqual(entry.actor, { ref: deps.facts.ref, host: deps.facts.host });
  return entry;
}

async function lostRetry(f: Fixture) {
  const { deps, doc, origin, pin, port, queue, stamp, tip } = f;
  await interrupted(f);
  const previous = await compete(port, { status: "paused" });
  const stampBefore = origin("rev-parse", previous + ":" + stamp);
  let pushes = 0;
  const lost: RecordPort = { ...port, push(commit, lease) {
    pushes++;
    assert.equal(port.push(commit, lease).kind, "pushed");
    return { kind: "offline", reason: "reply lost" };
  } };
  const retry = await applyBoardDecision(pin(), replay, approve, { ...deps, port: lost });
  assert.deepEqual(retry, { kind: "queued", pending: 1 });
  const accepted = tip();
  const [receipt] = queue();
  assert(receipt?.attempt?.previous?.length === 1);
  assert.equal(receipt.attempt.commit, accepted);
  assert.equal(origin("rev-parse", accepted + "^"), previous);
  assert.partialDeepStrictEqual(doc(spec), { owner: "Sam", status: "paused", planVersion: 2 });
  const descendant = await compete(port, { owner: "Joan" });
  assert.deepEqual(reconcileAttempt(port, { kind: "at", sha: descendant }, receipt, receipt.attempt), { unchanged: true });
  assert.equal((await applyBoardDecision(pin(), replay, approve, { ...deps, port: lost })).kind, "reconciled");
  assert.equal(pushes, 1);
  assert.equal(tip(), descendant);
  assert.equal(doc(spec).owner, "Joan");
  assert.equal(origin("rev-parse", descendant + ":" + stamp), stampBefore);
  assert.deepEqual(queue(), []);
  return { accepted, descendant };
}

async function conflict(f: Fixture) {
  const { deps, pin, port, queue, tip, doc } = f;
  await interrupted(f);
  const winner = await compete(port, { owner: "Joan" });
  const mark = { ...replay, action: "keep-pending" } as const;
  const drop = { ...replay, action: "keep-published" } as const;
  assert.equal((await applyBoardDecision(pin(), replay, approve, deps)).kind, "refused");
  assert.equal((await applyBoardDecision(pin(), mark, approve, deps)).kind, "conflict");
  assert(queue()[0]?.refused);
  assert.equal((await applyBoardDecision(pin(), drop, async () => denied, deps)).kind, "refused");
  assert.equal(queue().length, 1);
  assert.equal((await applyBoardDecision(pin(), drop, approve, deps)).kind, "kept-published");
  assert.deepEqual(queue(), []);
  assert.equal(doc(spec).owner, "Joan");
  assert.equal(tip(), winner);
  return { winner };
}

export async function boardDecisionProof(repo: TestRepo, runner: Runner, scenario: "lost" | "conflict") {
  const seed = await seedBoardAction(repo, runner);
  const f = setup(repo, runner);
  const landed = await batch(f);
  const result = scenario === "lost" ? await lostRetry(f) : await conflict(f);
  assert.equal(repo.git("status", "--porcelain"), "");
  assert.equal(repo.git("rev-parse", "HEAD"), seed.main);
  assert.equal(f.origin("rev-parse", "main"), seed.main);
  return { scenario, ...seed, landed, ...result };
}

if (import.meta.main) {
  const env = process.env;
  const allowed = new Set(["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_CEILING_DIRECTORIES"]);
  assert(Bun.argv.length === 2 && env.GIT_CONFIG_GLOBAL === "/dev/null" && env.GIT_CONFIG_NOSYSTEM === "1"
    && env.GIT_ALLOW_PROTOCOL === "file" && !Object.keys(env).some(key => key.startsWith("GIT_") && !allowed.has(key)));
  const unexpected: string[][] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git") {
      unexpected.push([...argv]);
      throw Error("Git only");
    }
    return isolatedRunner.run(argv, options);
  } };
  for (const scenario of ["lost", "conflict"] as const) {
    const repo = repoWithOrigin("board-decision-");
    try {
      const result = await boardDecisionProof(repo, runner, scenario);
      assert.deepEqual(unexpected, []);
      console.log(JSON.stringify({ ...result, unexpected }));
    } finally { repo.cleanup(); }
  }
}
