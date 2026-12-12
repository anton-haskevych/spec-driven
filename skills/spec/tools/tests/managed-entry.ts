import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { readOriginClaims } from "../claims/remote-read";
import type { ManagedBoardDeps } from "../commands/managed-board";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { enterManaged } from "../runtime/codex/managed-entry";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { verifyWriter } from "../runtime/writer-contract";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { freshEntryChecks } from "./managed-entry-fresh";
import { claimant, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";
import { syncEntryChecks } from "./sync-entry";

const branch = "feat/alpha";
const ref = claimRef("alpha", "1");
const timeout = 60_000;
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { version: "test", revision: "sha256:" + "a".repeat(64) };
const holder = { host: hostname(), user: "spec-tests" };

export function fixture(repo: TestRepo, docs: "main" | "branch", phaseEntry?: string, fresh = false) {
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + "\nboard:\n  record: on\n---\n");
  repo.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n");
  repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work (phases/phase-1.md)\n"
    + (phaseEntry ? "- [ ] Phase 2 — More work (phases/phase-2.md)\n" : ""));
  repo.write("docs/specs/alpha/phases/phase-1.md", phaseEntry ?? "# Phase 1\n");
  if (phaseEntry) repo.write("docs/specs/alpha/phases/phase-2.md", "# Phase 2\n");
  if (!fresh) repo.write("docs/specs/alpha/in-flight/phase-1.md", "Continue here.\n");
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  if (!fresh) {
    repo.write("src/alpha.ts", "code");
    repo.commitAll("work");
  }
  repo.git("push", "-q", "origin", branch);
  return {
    generation: crypto.randomUUID(), shared: true,
    target: { ...target, docs, defaultBranch: "main", branch, head: repo.git("rev-parse", "HEAD") },
  } as const;
}

export function ports(repo: TestRepo, own: SessionRef, generation: string, runners: { runner: Runner; asyncRunner: AsyncRunner }) {
  const { runner, asyncRunner } = runners;
  const cwd = realpathSync(repo.dir);
  const sources = [claudeSource, codexSource];
  const installations = sources.map((source) => ({
    source, candidate: { root: source.runtime === own.source.runtime ? root : "/other-package", ...candidate },
  }));
  const origin = claimOriginKey(gitAt(cwd, runner));
  if (!origin.ok) throw Error(origin.reason);
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
  const snapshot: SessionSnapshot = {
    coverage: sources.map((source) => ({ state: "complete", source })),
    sessions: [runtimeSession(own, { cwd })],
  };
  const board: ManagedBoardDeps = {
    installations, own, runner, now: () => new Date(),
    inspectCandidate: (root) => ({ ok: true, value: { root, ...candidate } }),
    refreshSessions: async () => ({ ok: true, value: snapshot }),
    ...(own.source.runtime === "claude"
      ? { env: { CLAUDE_CODE_SESSION_ID: own.id }, readClaudeInitiator: () => ({ ok: true, value: { binding: own } }) }
      : { env: { CODEX_THREAD_ID: own.id } }),
  };
  const claims: OwnershipDeps = {
    runner, own, holder, now: () => new Date().toISOString(),
    verifyWriter: (verifyLease) => verifyWriter({ ...board, projectDir: cwd, verifyLease }, generation),
    read: () => loadRuntimeBoardInputs(cwd, { local: false }, {
      runner, asyncRunner, legacySource: claudeSource,
      remote: { holder, legacySource: () => claudeSource, read: readOriginClaims(runner) },
      readers: sources.map((source) => ({ source, read: async () => ({
        sessions: own.source.runtime === source.runtime ? snapshot.sessions : [],
        coverage: [{ source, state: "complete" }],
      }) })),
    }),
  };
  return { cwd, board, claims };
}

export function entryChecks(create: (prefix: string) => TestRepo, runner: Runner, git: AsyncRunner) {
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  describe.each(["branch", "main"] as const)("managed entry with docs %s", (docs) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("managed-resume-"); });
    afterAll(() => repo.cleanup());
    test("resume stops, remembers the confirmed target and registers only on main", async () => {
      const op = fixture(repo, docs);
      const own = docs === "branch" ? claimant : { ...claimant, source: claudeSource };
      const deps = ports(repo, own, op.generation, { runner, asyncRunner });
      const { cwd } = deps;
      const before = repo.git("ls-remote", "origin");
      const orientation = await enterManaged(cwd, { ...op, action: "resume" }, deps);
      if (!orientation.ok) throw Error(orientation.reason);
      if (orientation.value.kind !== "orientation" || !orientation.value.confirmation) throw Error("missing orientation");
      expect("entry" in orientation.value).toBeFalse();
      const { confirmation } = orientation.value;
      const confirm = { ...op, action: "confirm", confirmation, confirmed: true } as const;
      const fresh = ports(repo, own, op.generation, { runner, asyncRunner });
      expect(await enterManaged(cwd, { ...op, action: "execute" }, fresh))
        .toMatchObject({ ok: false, reason: expect.stringContaining("confirm") });
      const peer = { ...own, id: "another" };
      const other = ports(repo, peer, op.generation, { runner, asyncRunner });
      expect((await enterManaged(cwd, { ...confirm, confirmation: { ...confirmation, own: peer } }, other)).ok).toBeFalse();
      expect(repo.git("ls-remote", "origin")).toBe(before);
      expect(existsSync(join(cwd, claimPath))).toBeFalse();
      const result = await enterManaged(cwd, confirm, fresh);
      if (!result.ok) throw Error(result.reason);
      if (result.value.kind !== "ready") throw Error("missing execution context");
      expect(result.value.mode).toBe("resume");
      expect(result.value.expected.local?.claim.ref).toEqual(own);
      expect(repo.git("ls-remote", "origin", ref)).toBe(result.value.expected.remote?.sha + "\t" + ref);
      if (docs === "branch") {
        expect(result.value.registration).toEqual({ kind: "skipped", reason: "branch" });
        expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
      } else {
        const registration = result.value.registration;
        if (registration.kind !== "registered") throw Error("missing registration");
        expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe(registration.sha + "\t" + RECORD_REF);
        expect(JSON.parse(repo.git("show", registration.sha + ":" + sessionDocPath(own)))).toMatchObject({ mode: "execute", ref: own });
      }
      expect((await enterManaged(cwd, confirm, fresh)).ok).toBeFalse();
    }, timeout);
  });
  failureChecks(create, runner, asyncRunner);
  syncEntryChecks(create, runner, asyncRunner, fixture, ports);
  pendingChecks(create, runner, asyncRunner);
  freshEntryChecks(create, (repo, own, generation) => ports(repo, own, generation, { runner, asyncRunner }));
}

function pendingChecks(create: (prefix: string) => TestRepo, base: Runner, asyncRunner: AsyncRunner) {
  describe.each(["pickup", "take", "register"] as const)("board change during %s", (stage) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("managed-interrupt-"); });
    afterAll(() => repo.cleanup());
    test("keeps the outbox intact and stops before the next shared write", async () => {
      const op = { ...fixture(repo, stage === "take" ? "branch" : "main"), action: "execute" } as const;
      const outbox = outboxDir(join(repo.dir, ".git"));
      const args = { spec: "alpha", key: "owner", value: "other" };
      const intent = { session: "earlier", command: "field", args, ...(stage === "pickup" ? {} : { refused: "conflict" }) };
      const queue = () => queueIntent(outbox, intent, new Date());
      let leased = false;
      let injected = false;
      const runner: Runner = { run(argv, options) {
        const result = base.run(argv, options);
        if (stage === "pickup" && argv.includes("--git-common-dir")) {
          if (existsSync(join(repo.dir, ".git/spec-board/workspace.lock"))) leased = true;
          else if (leased && !injected) {
            queue();
            injected = true;
          }
        }
        if (stage === "take" && argv.includes("ls-remote") && argv.includes("--refs") && argv.at(-1) === ref && !injected) {
          queue();
          injected = true;
        }
        return result;
      } };
      const deps = ports(repo, claimant, op.generation, { runner, asyncRunner });
      if (stage === "register") {
        const refresh = deps.board.refreshSessions;
        deps.board.refreshSessions = async () => {
          queue();
          return refresh();
        };
      }
      const result = await enterManaged(deps.cwd, op, deps);
      expect(listOutbox(outbox)).toMatchObject([intent]);
      expect(result.ok).toBeFalse();
      expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
      if (stage === "register") {
        expect(result.partialClaim?.local?.claim.ref).toEqual(claimant);
        expect(repo.git("ls-remote", "origin", ref)).toBe(result.partialClaim?.remote?.sha + "\t" + ref);
      } else {
        expect(repo.git("ls-remote", "origin", ref)).toBe("");
        expect(existsSync(join(deps.cwd, claimPath))).toBeFalse();
      }
    }, timeout);
  });
}

function failureChecks(create: (prefix: string) => TestRepo, base: Runner, asyncRunner: AsyncRunner) {
  describe.each(["claim", "register", "normal", "displaced"])("direct execution with %s reply", (lost) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("managed-execute-"); });
    afterAll(() => repo.cleanup());
    test("each effect runs once, preserving the reservation even on lost responses", async () => {
      const op = { ...fixture(repo, "main"), action: "execute" } as const;
      const writes: string[] = [];
      const runner: Runner = { run(argv, options) {
        const result = base.run(argv, options);
        if (argv[1] === "push") {
          const effect = argv.some((arg) => arg.endsWith(":" + RECORD_REF)) ? "register" : "claim";
          writes.push(effect);
          if (lost === effect) return { code: 1, stderr: "lost response", stdout: "" };
        }
        return result;
      } };
      const deps = ports(repo, claimant, op.generation, { runner, asyncRunner });
      if (lost === "displaced") {
        const refresh = deps.board.refreshSessions;
        deps.board.refreshSessions = async () => {
          repo.write(claimPath, "changed after ownership preview");
          return refresh();
        };
      }
      const result = await enterManaged(deps.cwd, op, deps);
      if (lost === "normal") expect(result).toMatchObject({ ok: true, value: { kind: "ready", mode: "execute" } });
      else expect(result.ok).toBeFalse();
      if (lost === "register" || lost === "displaced") expect(result.partialClaim?.local?.claim.ref).toEqual(claimant);
      expect(repo.git("ls-remote", "origin", ref)).toContain(ref);
      expect(existsSync(join(deps.cwd, claimPath))).toBe(lost !== "claim");
      expect((await enterManaged(deps.cwd, op, deps)).ok).toBeFalse();
      expect(writes).toEqual(lost === "claim" || lost === "displaced" ? ["claim"] : ["claim", "register"]);
    }, timeout);
  });
}
