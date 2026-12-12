import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { pushClaim } from "../claims/remote";
import { readOriginClaims } from "../claims/remote-read";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { managedPickup, type PickupRequest } from "../commands/managed-pickup";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { claimPath, holder, target } from "./claims-managed-fixture";
import { claim } from "./factories";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { joinedFiles, type Writable } from "./tree";

export interface Fixture extends Writable {
  dir: string;
  git(...args: string[]): string;
  commitAll(message: string): void;
}

const branch = "feat/alpha";
const note = "Continue here.\n";
const notePath = "docs/specs/alpha/in-flight/phase-1.md";
const timeout = 60_000;
const phase = phaseDoc({ handoff: { note, by: "previous", at: "2026-12-11T21:00:00Z" } });

function publishRecord(repo: Fixture, runner: Runner, previous?: string, owner = holder.user) {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing record port");
  const seed = joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT, owner });
  const files = Object.entries(seed).map(([path, value]) => ({ path, text: serializeDoc(value) }));
  const base = previous ? { kind: "at", sha: previous } as const : { kind: "absent" } as const;
  const commit = port.commit(base, files, "phase handoff");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, base).kind).toBe("pushed");
  return commit.value;
}

function publish(repo: Fixture, docs: PickupRequest["docs"], joined: boolean) {
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + (joined ? "\nboard:\n  record: on" : "") + "\n---\n");
  if (joined) {
    joinedFiles(repo, [phase]);
    repo.write(notePath, "ignore frozen file");
  } else {
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n");
    repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work (phases/phase-1.md)\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "# Phase 1\n");
    if (docs === "main") repo.write(notePath, note);
  }
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  if (!joined && docs === "branch") repo.write(notePath, note);
  repo.write("src/alpha.ts", "code");
  repo.commitAll("work");
  repo.git("push", "-q", "origin", branch);
  return { ...target, docs, defaultBranch: "main", branch, head: repo.git("rev-parse", "HEAD") };
}

export function readers(repo: Fixture, runner: Runner, asyncRunner: AsyncRunner, claude: boolean): OwnershipDeps {
  const cwd = realpathSync(repo.dir);
  const own = claude ? { ...claimant, source: claudeSource } : claimant;
  return {
    runner, own, holder, now: () => new Date().toISOString(), verifyWriter: (verify) => verify(),
    read: () => loadRuntimeBoardInputs(cwd, { local: false }, {
      runner, asyncRunner, legacySource: claudeSource,
      remote: { holder, legacySource: () => claudeSource, read: readOriginClaims(runner) },
      readers: [codexSource, claudeSource].map((source) => ({ source, read: async () => ({
        sessions: own.source.runtime === source.runtime ? [runtimeSession(own, { cwd })] : [],
        coverage: [{ source, state: "complete" }],
      }) })),
    }),
  };
}

export function managedPickupChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  for (const joined of [true, false]) {
    test.each(["main", "branch"] as const)("managed pickup of " + (joined ? "joined" : "file") + " handoff with docs %s", async (docs) => {
      const repo = fixture();
      const cwd = realpathSync(repo.dir);
      const input = publish(repo, docs, joined);
      const recordHead = joined ? publishRecord(repo, runner) : null;
      const deps = readers(repo, runner, asyncRunner, joined);
      const refs = () => repo.git("ls-remote", "origin");
      const before = refs();
      const stageA = await managedPickup(cwd, { ...input, mode: "resume" }, deps);
      expect(stageA).toMatchObject({ ok: true, value: { kind: "orientation", note, confirmation: { recordHead } } });
      if (!stageA.ok || stageA.value.kind !== "orientation" || !stageA.value.confirmation) throw Error("missing orientation");
      expect("entry" in stageA.value).toBeFalse();
      const { confirmation } = stageA.value;
      const resume = { ...input, mode: "resume", confirmation } as const;
      expect(await managedPickup(cwd, resume, deps)).toMatchObject({ ok: true, value: { kind: "ready", note, mode: "resume" } });
      expect(await managedPickup(cwd, { ...input, mode: "execute" }, deps))
        .toMatchObject({ ok: true, value: { kind: "ready", mode: "execute", entry: expect.stringContaining("Phase 1") } });
      expect((await managedPickup(cwd, resume, readers(repo, runner, asyncRunner, !joined))).ok).toBeFalse();
      expect(refs()).toEqual(before);
      expect(repo.git("status", "--porcelain")).toBe("");
      if (recordHead) {
        publishRecord(repo, runner, recordHead, "Other person");
        expect(await managedPickup(cwd, resume, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("owner") });
      } else {
        repo.write(notePath, "local progress");
        expect((await managedPickup(cwd, resume, deps)).ok).toBeFalse();
        expect(readFileSync(join(cwd, notePath), "utf8")).toBe("local progress");
      }
    }, timeout);
  }
  interruptionChecks(fixture, runner, asyncRunner);
  lateChecks(fixture, runner, asyncRunner);
}

function interruptionChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test("published snapshot needs shared history before the next edit even if the note matches", async () => {
    const repo = fixture();
    const input = publish(repo, "main", false);
    const cwd = realpathSync(repo.dir);
    const deps = readers(repo, runner, asyncRunner, false);
    repo.write(notePath, "updated");
    repo.commitAll("handoff");
    repo.git("push", "-q", "origin", branch);
    input.head = repo.git("rev-parse", "HEAD");
    const execute = { ...input, mode: "execute" } as const;
    expect(await managedPickup(cwd, execute, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("Sync") });
    repo.git("checkout", "-q", "main");
    repo.write(notePath, "updated");
    repo.commitAll("docs(spec): snapshot alpha");
    repo.git("push", "-q", "origin", "main");
    repo.git("checkout", "-q", branch);
    expect(await managedPickup(cwd, { ...input, mode: "resume" }, deps))
      .toMatchObject({ ok: true, value: { kind: "orientation", syncRequired: expect.stringContaining("Sync") } });
    expect(await managedPickup(cwd, execute, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("Sync") });
    expect(repo.git("rev-parse", "HEAD")).toBe(input.head);
    repo.git("merge", "-q", "--no-edit", "main");
    input.head = repo.git("rev-parse", "HEAD");
    expect((await managedPickup(cwd, { ...input, mode: "execute" }, deps)).ok).toBeFalse();
    repo.git("push", "-q", "origin", branch);
    expect((await managedPickup(cwd, { ...input, mode: "execute" }, deps)).ok).toBeTrue();
  }, timeout);

}

function lateChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test("a local claim appearing after online discovery blocks pickup", async () => {
    const repo = fixture();
    const input = { ...publish(repo, "branch", false), mode: "execute" } as const;
    const cwd = realpathSync(repo.dir);
    const deps = readers(repo, runner, asyncRunner, false);
    const interrupted: OwnershipDeps = { ...deps, async read() {
      const observed = await deps.read();
      repo.write(claimPath, JSON.stringify(claim({ ...target, workspace: cwd })));
      return observed;
    } };
    expect(await managedPickup(cwd, input, interrupted)).toMatchObject({ ok: false, reason: expect.stringContaining("local claims") });
    expect(readFileSync(join(cwd, claimPath), "utf8")).toContain("alpha");
  }, timeout);

  test("a late unsent board edit blocks pickup even after clean discovery", async () => {
    const repo = fixture();
    const input = { ...publish(repo, "main", true), mode: "execute" } as const;
    publishRecord(repo, runner);
    const cwd = realpathSync(repo.dir);
    const deps = readers(repo, runner, asyncRunner, true);
    const interrupted: OwnershipDeps = { ...deps, async read() {
      const observed = await deps.read();
      const queued = outboxDir(join(cwd, ".git"));
      queueIntent(queued, { session: "earlier", command: "field", args: { spec: target.spec } }, new Date());
      return observed;
    } };
    expect(await managedPickup(cwd, input, interrupted)).toMatchObject({ ok: false, reason: expect.stringContaining("queued") });
  }, timeout);

  test("unreleased origin claim is preserved even if it appeared after discovery", async () => {
    const repo = fixture();
    const input = { ...publish(repo, "main", true), mode: "execute" } as const;
    publishRecord(repo, runner);
    const cwd = realpathSync(repo.dir);
    const deps = readers(repo, runner, asyncRunner, true);
    const interrupted: OwnershipDeps = { ...deps, async read() {
      const observed = await deps.read();
      const result = pushClaim(gitAt(cwd, runner), { holder, claim: claim({ ...target, workspace: cwd }) }, { kind: "absent" });
      if (result.kind !== "pushed") throw Error("cannot seed origin claim");
      return observed;
    } };
    expect(await managedPickup(cwd, input, interrupted)).toMatchObject({ ok: false, reason: expect.stringContaining("ownership changed") });
    const before = repo.git("ls-remote", "origin");
    expect(await managedPickup(cwd, input, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("outstanding") });
    expect(repo.git("ls-remote", "origin")).toBe(before);
  }, timeout);
}
