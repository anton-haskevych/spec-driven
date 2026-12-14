import { buildRuntimeBoard } from "../board/runtime-board";
import { readOriginClaims } from "../claims/remote-read";
import { observeProject } from "../commands/observe";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { runtimeSession } from "./runtime-claim-factories";
import assert from "node:assert/strict";
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join, relative } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import { prDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPageRequest } from "../runtime/codex/page-request";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { inspectLocalRecord } from "../runtime/codex/record-status";
import { sessionDocPath } from "../sessions/session-doc";
import { boardCommands } from "./board-command-fixture";
import type { seedBoardAction } from "./fixtures/board-action-proof";
import type { TestRepo } from "./git-repo";
import { prTarget, statusResponse } from "./pr-sync-observation-fixture";
import { prDoc, sessionDoc } from "./record-factories";

const path = prDocPath("alpha", "default");
const command = ["pr", "sync", "alpha"];
type Scenario = "approve" | "review" | "pending" | "lost" | "head" | "closed" | "number" | "base" | "readback" | "passive" | "unchanged" | "unselected";

async function fixture(repo: TestRepo, isolated: Runner, seedBoard: typeof seedBoardAction) {
  const { main } = await seedBoard(repo, isolated);
  repo.git("switch", "-q", "-c", "feat/alpha");
  repo.commitAll("reviewed changes");
  const target = prTarget(repo.git("rev-parse", "HEAD"), main);
  const { branch, number, head } = target;
  repo.git("push", "-q", "origin", branch);
  const f = boardCommands(repo, { run(argv, options) {
    if (argv[1] === "remote" && argv[2] === "get-url" && argv.at(-1) === "origin")
      return { code: 0, stdout: target.origin + "\n", stderr: "" };
    return isolated.run(argv, options);
  } });
  const prior = { ...prDoc({ group: "default", branch, number, headRefOid: head, state: "draft" }), extension: "kept" };
  const registration = sessionDoc({ ref: f.own, spec: "alpha", branch, mode: "babysit", host: hostname(), tree: basename(f.cwd),
    who: "spec-tests", planVersion: 1, lastWriteAt: isoTimestamp(new Date()) });
  const port = gitRecordPort(gitAt(f.cwd, isolated));
  assert(port);
  const seed = await writeRecord(port, () => ({ ops: [
    { op: "create", path, doc: prior },
    { op: "create", path: sessionDocPath(f.own), doc: registration },
  ] }), { validate: validateRecordDoc });
  assert(seed.kind === "landed");
  f.turn.request = command.join(" ");
  const file = join(outboxDir(f.common), "1.json");
  const pending = JSON.stringify({ n: 1, queuedAt: new Date().toISOString(), session: "another", command: "field",
    args: { spec: "alpha", value: "private content" } });
  return { ...f, prior, target, original: seed.tip, file, pending };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

function record(repo: TestRepo, f: Fixture, scenario: Scenario) {
  const counters = { commit: false, afterCommit: 0, injected: false, queries: 0 };
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "gh") {
      if (argv.slice(1, 5).join(" ") !== "api --hostname github.com graphql" || argv[5] !== "-f"
        || !argv[6]?.startsWith("query=query BoardStatus(") || argv[6].includes("mutation")
        || argv.slice(7).join(" ") !== "-f owner=fixture -f name=example -F number=875") {
        f.unexpected.push(argv.join(" "));
        throw Error("unexpected GitHub command");
      }
      const response = statusResponse(f.target);
      counters.queries++;
      if (scenario === "unchanged" && counters.queries === 1) response.data.repository.pullRequest.isDraft = true;
      if (counters.commit && ++counters.afterCommit === 2 && scenario === "review")
        response.data.repository.pullRequest.reviewDecision = "CHANGES_REQUESTED";
      const pr = response.data.repository.pullRequest;
      if (counters.queries > 1) {
        if (scenario === "base") pr.baseRefOid = pr.baseRef.target.oid = "f".repeat(40);
        if (scenario === "head") pr.headRefOid = pr.headRef.target.oid = "f".repeat(40);
        if (scenario === "closed") pr.state = "CLOSED";
        if (scenario === "number") {
          pr.number++;
          pr.url = response.data.repository.url + "/pull/" + pr.number;
        }
      }
      return { code: 0, stdout: JSON.stringify(response), stderr: "" };
    }
    if (scenario === "readback" && !counters.injected && f.sends.length && argv[1] === "ls-remote" && argv.includes(RECORD_REF)) {
      counters.injected = true;
      return { code: 1, stdout: "", stderr: "readback unavailable" };
    }
    if (argv[1] === "push") assert(argv.includes("--force-with-lease=" + RECORD_REF + ":" + f.original));
    const result = f.runner.run(argv, options);
    if (argv[1] === "commit-tree") counters.commit = true;
    if (scenario === "pending" && counters.afterCommit === 2 && argv[1] === "ls-remote" && argv.includes(RECORD_REF)) {
      repo.write(relative(f.cwd, f.file), f.pending);
      counters.injected = true;
    }
    return result;
  } };
  const readers = { ...f.readers, board: { ...f.readers.board, runner } };
  return { counters, run: (argv: string[]) => runCoordinationRequest(argv, readers) };
}

async function inspect(repo: TestRepo, f: Fixture) {
  const calls: string[] = [];
  const runner: Runner = { run(argv, options) {
    calls.push(argv[1]!);
    return f.runner.run(argv, options);
  } };
  const before = repo.git("show-ref");
  const file = join(f.cwd, "docs/specs/alpha/progress.md");
  const text = readFileSync(file, "utf8");
  const result = await runPageRequest(["page", "--local", "--json"], undefined, async () => inspectLocalRecord(f.cwd, {
    actor: { ref: f.own, host: hostname() }, now: new Date(), refresh: async () => true,
  }, runner));
  assert(result.ok, JSON.stringify(result));
  expect(JSON.parse(result.value)).toMatchObject({
    page: { specs: [{ spec: "alpha", recordedPrs: [{ number: 875, state: "draft" }], export: { changed: expect.arrayContaining(["progress.md"]) } }] },
    snapshot: { readOnly: true, tip: f.original, pending: 1, queue: [{ status: "other" }] },
  });
  expect(result.value).not.toContain("private content");
  expect(readFileSync(file, "utf8")).toBe(text);
  expect(readFileSync(f.file, "utf8")).toBe(f.pending);
  expect(calls.every(name => ["remote", "config", "rev-parse", "symbolic-ref", "for-each-ref", "cat-file", "ls-tree"].includes(name))).toBeTrue();
  expect(repo.git("show-ref")).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
}

export async function prStatusCommand(repo: TestRepo, isolated: Runner, scenario: Scenario, seedBoard: typeof seedBoardAction) {
  const f = await fixture(repo, isolated, seedBoard);
  const { counters, run } = record(repo, f, scenario);
  try {
    if (scenario === "passive") {
      repo.write(relative(f.cwd, f.file), f.pending);
      await inspect(repo, f);
      await automaticObservation(f);
      return;
    }
    if (scenario === "unselected") f.turn.request = "status alpha";
    if (scenario === "lost") Object.assign(f.fault, { at: 1, lost: true });
    const result = await run(command);
    if (scenario === "approve") assert.equal(result.ok && result.value.kind, "landed");
    expect(f.stages).toEqual(["question"]);
    if (scenario === "unchanged" || scenario === "unselected") {
      if (scenario === "unchanged") {
        expect(result).toMatchObject({ ok: true, value: { kind: "unchanged" } });
        expect((await run(command)).ok).toBeFalse();
      } else expect(result.ok).toBeFalse();
      expect(f.sends).toBeEmpty();
      expect(f.tip()).toBe(f.original);
      return;
    }
    if (scenario === "approve" || scenario === "lost" || scenario === "readback") {
      if (scenario === "readback") expect(counters.injected).toBeTrue();
      expect(f.remote("rev-parse", f.tip() + "^")).toBe(f.original);
      if (scenario === "approve") expect(result).toMatchObject({ ok: true, value: { kind: "landed", sha: f.tip() } });
      else expect(result).toMatchObject({ ok: false, status: "reconcile", reason: expect.stringContaining("Verify the board") });
      expect(f.remote("diff", "--name-only", f.original, f.tip())).toBe(path);
      expect(JSON.parse(f.remote("show", f.tip() + ":" + path))).toEqual({ ...f.prior, state: "open" });
      expect((await run(command)).ok).toBeFalse();
      f.turn.id = crypto.randomUUID();
      expect(await run(command)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
      expect(f.sends).toHaveLength(1);
    } else {
      expect(result.ok).toBeFalse();
      expect(f.sends).toEqual([]);
      expect(f.tip()).toBe(f.original);
      if (scenario === "base" || scenario === "head" || scenario === "closed" || scenario === "number") expect(counters.queries).toBe(2);
      else expect(counters.afterCommit).toBe(2);
      if (scenario === "pending") {
        expect(counters.injected).toBeTrue();
        expect(result).toMatchObject({ reason: expect.stringContaining("Pending changes: 1") });
        expect(await run(command)).toMatchObject({ ok: false, reason: expect.stringContaining("Pending changes: 1") });
      }
    }
    expect(f.remote("rev-parse", "main")).toBe(f.target.main);
    expect(f.remote("rev-parse", f.target.branch)).toBe(f.target.head);
  } finally { expect(f.unexpected).toEqual([]); }
}

async function automaticObservation(f: Fixture) {
  const { own, runner, cwd, original, target } = f;
  const calls: string[] = [];
  const remote = { holder: { host: hostname(), user: "spec-tests" }, read: readOriginClaims(runner), legacySource: () => CLAUDE_CODE_SOURCE };
  const output = await observeProject(cwd, { kind: "board", args: { local: false, json: true } }, {
    own, runner, now: new Date(), remote, legacySource: CLAUDE_CODE_SOURCE,
    readers: [{ source: own.source, async read() {
      return { sessions: [runtimeSession(own, { cwd })], coverage: [{ source: own.source, state: "complete" }] };
    } }],
    asyncRunner: { async run(argv, options) {
      if (argv[0] !== "gh") return runner.run(argv, options);
      assert.equal(argv.slice(0,4).join(" "), "gh pr list --state");
      const state = argv[4]!;
      calls.push(state);
      const row = { number: target.number, headRefName: target.branch, headRefOid: target.head, isDraft: false,
        statusCheckRollup: [], url: "https://github.com/fixture/example/pull/875" };
      return { code: 0, stdout: JSON.stringify(state === "open" ? [row] : []), stderr: "" };
    } },
    buildRuntimeBoard(inputs, ...args) {
      expect(inputs.prDocs.get("alpha")).toMatchObject([{ number: target.number, state: "open" }]);
      expect(inputs.plans.prs("alpha")).toMatchObject([{ number: target.number, state: "draft" }]);
      return buildRuntimeBoard(inputs, ...args);
    },
  });
  assert(output.ok, JSON.stringify(output));
  expect(JSON.parse(output.value).board.footer.observation).toContain("1 pending board change on this machine");
  expect(calls.sort()).toEqual(["all", "open"]);
  expect(f.tip()).toBe(original);
  expect(f.sends).toBeEmpty();
  expect(readFileSync(f.file, "utf8")).toBe(f.pending);
}
