import { expect, test } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import { managedTidy, type ManagedTidyDeps, type ManagedTidyRequest } from "../commands/managed-tidy";
import { ON_BOARD } from "../phases/template";
import { manualReadLine } from "../plan/banner";
import { phaseDocPath } from "../plan/kinds";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { RECORD_REF } from "../record/layout";
import type { SessionRef } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import type { TestRepo } from "./git-repo";
import { pointer, SPEC } from "./join-fixtures";
import type { ManagedJoinFixture } from "./managed-join-remote";
import { claimant } from "./runtime-claim-factories";

const dir = "docs/specs/" + SPEC + "/";
const first = dir + pointer("1");
const second = dir + pointer("2");
const progress = dir + "progress.md";

export function managedTidyChecks(current: () => TestRepo, fixture: (own?: SessionRef) => ManagedJoinFixture) {
  async function joined(own = claimant) {
    const setup = fixture(own);
    const result = await setup.run();
    if (!result.ok) throw Error(result.reason);
    const { main, sha } = result.value;
    const request: ManagedTidyRequest = { ...setup.request, action: "join-tidy", banner: main, main, recordSha: sha };
    const run = (change: Partial<ManagedTidyRequest> = {}, override: Partial<ManagedTidyDeps> = {}) => {
      const input = { ...request, ...change };
      return managedTidy(setup.dir, input, {
        ...setup.deps,
        authorize: (scope) => isDeepStrictEqual(scope, { ...input, own, projectDir: setup.dir })
          ? { ok: true, value: true } : { ok: false, reason: "wrong operation" },
        ...override,
      });
    };
    return { ...setup, request, run };
  }

  test("managed tidy removes only onboarded files on the verified banner tip and recognizes a completed retry", async () => {
    const repo = current();
    const head = repo.git("rev-parse", "HEAD");
    const { request, run, remote } = await joined();
    repo.write("other.md", "local edits");
    repo.git("add", "other.md");
    const status = repo.git("status", "--porcelain");
    const result = await run();
    expect(result).toMatchObject({ ok: true, value: { kind: "tidied", files: ["progress.md", pointer("1"), pointer("2")], held: [] } });
    const main = remote("rev-parse", "main");
    expect(result).toMatchObject({ attemptedSha: main, value: { main } });
    expect(remote("rev-parse", "main^")).toBe(request.banner);
    expect(remote("show", "main:" + progress)).toContain(manualReadLine(SPEC));
    expect(remote("show", "main:" + second)).toContain(ON_BOARD);
    expect(remote("rev-parse", RECORD_REF)).toBe(request.recordSha);
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(repo.git("status", "--porcelain")).toBe(status);
    expect(await run({ main })).toMatchObject({ ok: true, value: { kind: "already", main } });
    expect(remote("rev-parse", "main")).toBe(main);
  }, 20_000);

  test("managed tidy leaves earlier branch work and a dirty filtered worktree untouched", async () => {
    const repo = current();
    const { run, remote } = await joined(legacyClaudeRef(claimant.id));
    const other = repo.clone("other");
    const branch = "feat/" + SPEC + "-more";
    other.git("checkout", "-qb", branch);
    other.write(first, "unmerged edits");
    other.commitAll("earlier work");
    other.write("unrelated", "next");
    other.commitAll("later commit");
    other.git("push", "-q", "origin", branch);
    const tree = repo.addWorktree("pending", "spec-driven/resolve-docs-test");
    tree.write(second, "other work");
    const result = await run();
    expect(result).toMatchObject({ ok: true, value: { kind: "tidied", files: ["progress.md"], held: [
      { pointer: pointer("1"), holders: ["branch origin/" + branch] },
      { pointer: pointer("2"), holders: ["tree pending"] },
    ] } });
    expect(remote("show", "main:" + first)).toContain("One");
    expect(remote("show", "main:" + second)).toContain("Alpha");
    expect(remote("show", "main:" + progress)).toContain(manualReadLine(SPEC));
    const main = remote("rev-parse", "main");
    expect(await run({ main })).toMatchObject({ ok: true, value: { kind: "held", main } });
    other.git("push", "-q", "origin", "--delete", branch);
    tree.git("update-index", "--assume-unchanged", second);
    expect(await run({ main })).toMatchObject({ ok: true, value: { kind: "tidied", files: [pointer("1")], held: [
      { pointer: pointer("2"), holders: ["tree pending"] },
    ] } });
  }, 20_000);

  test("managed tidy refuses an unapproved operation, stale target, missing native caller or pending board write", async () => {
    const { run, request, remote, deps } = await joined();
    expect((await run({}, { authorize: () => ({ ok: false, reason: "denied" }) })).ok).toBeFalse();
    expect((await run({}, { env: {} })).ok).toBeFalse();
    expect((await run({ generation: crypto.randomUUID() })).ok).toBeFalse();
    expect((await run({ originKey: "b".repeat(64) })).ok).toBeFalse();
    expect((await run({ recordSha: request.main })).ok).toBeFalse();
    expect((await run({ banner: request.recordSha })).ok).toBeFalse();
    let reads = 0;
    const expired = await run({}, { refreshSessions: () => ++reads === 1 ? deps.refreshSessions()
      : Promise.resolve({ ok: true, value: { sessions: [], coverage: [] } }) });
    expect(reads).toBe(2);
    expect(expired.ok).toBeFalse();
    current().write(".git/spec-board/outbox/1.json", "{}");
    expect((await run()).ok).toBeFalse();
    expect(remote("rev-parse", "main")).toBe(request.main);
  }, 20_000);

  test("managed tidy cannot erase a task added since join even with authority at the new tip", async () => {
    const { request, run, remote } = await joined();
    const other = current().clone("advance");
    other.write(second, other.git("show", "HEAD:" + second) + "\n- [ ] Added since join\n");
    other.commitAll("later task");
    other.git("push", "-q", "origin", "main");
    const main = remote("rev-parse", "main");
    expect((await run()).ok).toBeFalse();
    expect((await run({ main })).ok).toBeFalse();
    expect((await run({ main, banner: main })).ok).toBeFalse();
    expect(remote("rev-parse", "main")).toBe(main);
    expect(remote("show", "main:" + second)).toContain("Added since join");
    expect(remote("rev-parse", RECORD_REF)).toBe(request.recordSha);
  }, 20_000);

  test("managed tidy refuses newly held files and authority loss during preparation", async () => {
    const { request, run, remote, deps } = await joined();
    const repo = current();
    let prepared = false;
    const result = await run({}, { runner: { run(argv, opts) {
      const response = deps.runner.run(argv, opts);
      if (argv[1] === "commit-tree") {
        prepared = true;
        repo.write(second, "late change");
      }
      return response;
    } } });
    expect(prepared).toBeTrue();
    expect(result.ok).toBeFalse();
    expect(result.attemptedSha).toBeUndefined();
    prepared = false;
    expect((await run({}, {
      runner: { run(argv, opts) {
        if (argv[1] === "commit-tree") prepared = true;
        return deps.runner.run(argv, opts);
      } },
      authorize: () => prepared ? { ok: false, reason: "expired" } : { ok: true, value: true },
    })).ok).toBeFalse();
    expect(prepared).toBeTrue();
    expect(remote("rev-parse", "main")).toBe(request.main);
  }, 20_000);

  test("managed tidy rejects a moved record and a complete-looking phase missing an onboarded task", async () => {
    const { request, run, remote, deps } = await joined();
    const other = current().clone("board");
    other.git("fetch", "-q", "origin", RECORD_REF);
    other.git("checkout", "-q", "--detach", "FETCH_HEAD");
    const path = phaseDocPath(SPEC, "2");
    const phase = readPhaseDoc(JSON.parse(other.git("show", "HEAD:" + path))).doc;
    if (!phase) throw Error("missing fixture phase");
    other.write(path, JSON.stringify({ ...phase, tasks: phase.tasks.slice(1) }));
    other.commitAll("lose onboarded task");
    const recordSha = other.git("rev-parse", "HEAD");
    const moved = await run({}, { runner: { run(argv, opts) {
      const response = deps.runner.run(argv, opts);
      if (argv[1] === "commit-tree") other.git("push", "-q", "origin", "HEAD:" + RECORD_REF);
      return response;
    } } });
    expect(remote("rev-parse", RECORD_REF)).toBe(recordSha);
    expect(moved.ok).toBeFalse();
    expect(moved.attemptedSha).toBeUndefined();
    expect((await run({ recordSha })).ok).toBeFalse();
    expect(remote("rev-parse", "main")).toBe(request.main);
    expect(remote("show", "main:" + second)).toContain("Alpha");
  }, 20_000);

  test("managed tidy records a lost acknowledgement once and never blindly retries", async () => {
    const { run, remote, request, deps } = await joined();
    let attempts = 0;
    const result = await run({}, { runner: { run(argv, opts) {
      const response = deps.runner.run(argv, opts);
      if (argv[1] !== "push") return response;
      attempts++;
      return { code: 1, stdout: "", stderr: "lost" };
    } } });
    expect(attempts).toBe(1);
    expect(result).toMatchObject({ ok: false, attemptedSha: remote("rev-parse", "main") });
    expect(remote("rev-parse", "main^")).toBe(request.main);
    expect(remote("rev-parse", RECORD_REF)).toBe(request.recordSha);
  }, 20_000);
}
