import { expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../claims/managed-store";
import { managedJoin, type ManagedJoinDeps, type ManagedJoinRequest } from "../commands/managed-join";
import { gitAt } from "../core/git";
import { bannerLine } from "../plan/banner";
import { specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";
import { managedTidyChecks } from "./managed-tidy-remote";
import { claimant, runtimeSession } from "./runtime-claim-factories";

const floor = ".git/spec-board/writer-floor.json";
const progress = "docs/specs/" + SPEC + "/progress.md";
const settings = "docs/specs/_playbook/settings.md";
const root = realpathSync(join(import.meta.dir, "../../../.."));

type Runners = Pick<ManagedJoinDeps, "runner" | "asyncRunner">;

function fixture(repo: TestRepo, { runner, asyncRunner }: Runners, own = claimant) {
  const dir = realpathSync(repo.dir);
  const origin = claimOriginKey(gitAt(dir, runner));
  if (!origin.ok || !origin.value) throw Error("fixture requires origin");
  const candidate = { version: "test", revision: "sha256:" + "a".repeat(64) };
  const installations = [legacyClaudeRef(own.id), claimant].map(({ source }) => ({
    source, candidate: { root: source.runtime === own.source.runtime ? root : "/other", ...candidate },
  }));
  const generation = crypto.randomUUID();
  const originKey = origin.value;
  repo.write(floor, JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const request: ManagedJoinRequest = { action: "join", spec: SPEC, generation, originKey, main: repo.git("rev-parse", "HEAD"), defaultBranch: "main" };
  const deps: ManagedJoinDeps = {
    runner, asyncRunner, own, installations, now: () => new Date("2026-12-11T12:00:00Z"),
    env: own.source.runtime === "codex" ? { CODEX_THREAD_ID: own.id } : {},
    readClaudeInitiator: () => ({ ok: true, value: { binding: own } }),
    authorize: (scope) => isDeepStrictEqual(scope, { ...request, projectDir: dir, own })
      ? { ok: true, value: true } : { ok: false, reason: "wrong target" },
    inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    refreshSessions: async () => ({ ok: true, value: {
      coverage: installations.map(({ source }) => ({ source, state: "complete" })),
      sessions: [runtimeSession(own, { cwd: dir })],
    } }),
  };
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const run = (overrides: Partial<ManagedJoinDeps> = {}, change: Partial<ManagedJoinRequest> = {}) =>
    managedJoin(dir, { ...request, ...change }, { ...deps, ...overrides });
  return { request, remote, run, dir, deps };
}

export type ManagedJoinFixture = ReturnType<typeof fixture>;

export function managedJoinChecks(current: () => TestRepo, runners: Runners) {
  managedTidyChecks(current, (own) => fixture(current(), runners, own));

  test("managed join verifies the stamped board commit and the banner without editing the checkout", async () => {
    const repo = current();
    const { run, request, remote } = fixture(repo, runners);
    const result = await run();
    expect(result).toMatchObject({ ok: true });
    expect(result).toMatchObject({ value: { kind: "joined", sha: remote("rev-parse", RECORD_REF), main: remote("rev-parse", "main") } });
    const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
    expect(doc(specDocPath(SPEC))).toMatchObject({ joinedFrom: request.main, phases: ["1", "2"] });
    expect(doc(sessionDocPath(claimant))).toMatchObject({ host: hostname(), ref: claimant, spec: SPEC, planVersion: 1 });
    expect(remote("show", "main:" + progress)).toContain(bannerLine("2026-12-11"));
    expect(repo.git("rev-parse", "HEAD")).toBe(request.main);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("managed join rejects unverified sessions, writer generations, origins and approvals", async () => {
    const repo = current();
    const { run, remote } = fixture(repo, runners);
    const granted = { authorize: () => ({ ok: true, value: true } as const) };
    expect((await run({ env: { CODEX_THREAD_ID: "another" } })).ok).toBeFalse();
    expect((await run({ refreshSessions: async () => ({ ok: true, value: { coverage: [], sessions: [] } }) })).ok).toBeFalse();
    expect((await run(granted, { generation: crypto.randomUUID() })).ok).toBeFalse();
    expect((await run(granted, { originKey: "a".repeat(64) })).ok).toBeFalse();
    expect((await run(granted, { main: "b".repeat(40) })).ok).toBeFalse();
    expect((await run({ authorize: () => ({ ok: false, reason: "declined" }) })).ok).toBeFalse();
    expect((await fixture(repo, runners, legacyClaudeRef(claimant.id)).run({ readClaudeInitiator: undefined })).ok).toBeFalse();
    expect(remote("for-each-ref", RECORD_REF)).toBe("");
  });

  test("managed join keeps the record and reports interruption if authority expires before the banner", async () => {
    const repo = current();
    const { run, request, remote } = fixture(repo, runners, legacyClaudeRef(claimant.id));
    const result = await run({ runner: { run(argv, options) {
      const sent = runners.runner.run(argv, options);
      if (argv[1] === "push" && argv.at(-1)?.endsWith(":" + RECORD_REF)) repo.write(floor, "{}");
      return sent;
    } } });
    expect(result).toMatchObject({ ok: false });
    const sha = remote("rev-parse", RECORD_REF);
    expect(result).toMatchObject({ recordSha: sha });
    expect(remote("rev-parse", "main")).toBe(request.main);
    expect(existsSync(join(repo.dir, ".git/spec-board/outbox"))).toBeFalse();
    const recovered = await fixture(repo, runners).run();
    expect(recovered).toMatchObject({ ok: true, value: { kind: "already", sha } });
    expect(remote("rev-parse", RECORD_REF)).toBe(sha);
    expect(remote("show", "main:" + progress)).toContain(bannerLine("2026-12-11"));
  });

  test("managed join protects a changed default tip even when the plan is already prepared", async () => {
    const repo = current();
    const { run, remote } = fixture(repo, runners);
    const other = repo.clone("advance");
    other.write(settings, "---\ndocs: branch\n---\n");
    other.commitAll("disable board");
    let moved = false;
    const result = await run({ runner: { run(argv, options) {
      const response = runners.runner.run(argv, options);
      if (!moved && argv[1] === "commit-tree") {
        other.git("push", "-q", "origin", "main");
        moved = true;
      }
      return response;
    } } });
    expect(moved).toBeTrue();
    expect(result.ok).toBeFalse();
    expect(remote("for-each-ref", RECORD_REF)).toBe("");
    expect(remote("rev-parse", "main")).toBe(other.git("rev-parse", "HEAD"));
  });

  test("managed join surfaces an uncertain record send without queuing or publishing a banner", async () => {
    const repo = current();
    const { run, request, remote } = fixture(repo, runners);
    const result = await run({ runner: { run(argv, options) {
      const response = runners.runner.run(argv, options);
      if (argv[1] === "push" && argv.at(-1)?.endsWith(":" + RECORD_REF)) return { code: 1, stdout: "", stderr: "lost acknowledgement" };
      return response;
    } } });
    expect(result).toMatchObject({ ok: false, attemptedSha: remote("rev-parse", RECORD_REF) });
    expect(result.recordSha).toBeUndefined();
    expect(remote("rev-parse", "main")).toBe(request.main);
    expect(existsSync(join(repo.dir, ".git/spec-board/outbox"))).toBeFalse();
  });

  test("managed join requires active docs main on origin and refuses frozen files with no board plan", async () => {
    const repo = current();
    for (const config of ["docs: branch\nboard:\n  record: on", "docs: main", "docs: main\nboard:\n  record: on"]) {
      repo.write(settings, "---\n" + config + "\n---\n");
      if (config.endsWith("on") && config.startsWith("docs: main")) repo.write(progress, bannerLine("2026-12-01") + "\n" + repo.git("show", "HEAD:" + progress));
      repo.commitAll("change settings");
      repo.git("push", "-q", "origin", "main");
      const { run, remote } = fixture(repo, runners);
      expect((await run()).ok).toBeFalse();
      expect(remote("for-each-ref", RECORD_REF)).toBe("");
    }
  });
}
