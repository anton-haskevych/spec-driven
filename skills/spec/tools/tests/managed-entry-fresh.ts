import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedPickup } from "../commands/managed-pickup";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { enterManaged } from "../runtime/codex/managed-entry";
import { pendingIntent } from "../runtime/codex/managed-entry-intent";
import type { SessionRef } from "../runtime/sessions";
import { claimPath, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { claimant, claudeSource } from "./runtime-claim-factories";

const branch = "feat/alpha";
const note = "docs/specs/alpha/in-flight/phase-1.md";
const timeout = 60_000;
type Ports = (repo: TestRepo, own: SessionRef, generation: string) => Parameters<typeof enterManaged>[2] & { cwd: string };
type Create = (prefix: string) => TestRepo;

function checkout(create: Create) {
  let repo: TestRepo;
  beforeAll(() => { repo = create("managed-first-"); });
  afterAll(() => repo.cleanup());
  return () => repo;
}

function publish(repo: TestRepo, docs: "main" | "branch") {
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + "\nboard:\n  record: on\n---\n");
  repo.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n");
  repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work (phases/phase-1.md)\n");
  repo.write("docs/specs/alpha/phases/phase-1.md", "# Phase 1\n\n## Deliverables\n\n- [ ] Build it\n");
  repo.write(".gitignore", "docs/specs/alpha/in-flight/\n");
  repo.commitAll("publish plan");
  repo.git("checkout", "-q", "-b", branch);
  repo.git("push", "-q", "origin", "main", branch);
  return {
    shared: true, generation: crypto.randomUUID(),
    target: { ...target, docs, defaultBranch: "main", branch, head: repo.git("rev-parse", "HEAD"), fresh: true },
  } as const;
}

export function freshEntryChecks(create: Create, ports: Ports) {
  describe("explicit first execution", () => {
    const branchRepo = checkout(create);
    const mainRepo = checkout(create);
    const interruptedRepo = checkout(create);
    const deletedRepo = checkout(create);

    test("Claude starts a pristine branch directly and takes the exact claim", async () => {
      const repo = branchRepo();
      const op = publish(repo, "branch");
      const own = { ...claimant, source: claudeSource };
      const deps = ports(repo, own, op.generation);
      const { fresh, ...continuation } = op.target;
      expect((await enterManaged(deps.cwd, { ...op, target: continuation, action: "execute" }, deps)).ok).toBeFalse();
      const result = await enterManaged(deps.cwd, { ...op, action: "execute" }, { ...deps, expectedOwn: own });
      if (!result.ok) throw Error(result.reason);
      if (result.value.kind !== "ready") throw Error("missing ready intent");
      expect(pendingIntent(result.value.intent)).toBeTrue();
      expect(result.value).toMatchObject({ kind: "ready", fresh, mode: "execute", registration: { kind: "skipped", reason: "branch" } });
      expect("note" in result.value).toBeFalse();
      expect(repo.git("ls-remote", "origin", claimRef("alpha", "1"))).toContain(claimRef("alpha", "1"));
      expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
    }, timeout);

    test("Codex binds a fresh orientation before a separate confirmation and registration", async () => {
      const repo = mainRepo();
      const op = publish(repo, "main");
      const deps = ports(repo, claimant, op.generation);
      const before = repo.git("ls-remote", "origin");
      const start = await enterManaged(deps.cwd, { ...op, action: "resume" }, deps);
      if (!start.ok) throw Error(start.reason);
      if (start.value.kind !== "orientation" || !start.value.confirmation) throw Error("missing orientation");
      expect("entry" in start.value || "note" in start.value || "intent" in start.value).toBeFalse();
      const { confirmation } = start.value;
      expect(confirmation).toMatchObject({ fresh: true });
      const confirm = { ...op, action: "confirm", confirmation, confirmed: true } as const;
      const { fresh, ...different } = confirmation;
      expect((await enterManaged(deps.cwd, { ...confirm, confirmation: different }, deps)).ok).toBeFalse();
      expect((await enterManaged(deps.cwd, { ...op, action: "execute" }, deps)).ok).toBeFalse();
      expect(repo.git("ls-remote", "origin")).toBe(before);
      const result = await enterManaged(deps.cwd, confirm, deps);
      if (!result.ok) throw Error(result.reason);
      if (result.value.kind !== "ready") throw Error("missing confirmed intent");
      expect(pendingIntent(result.value.intent)).toBeTrue();
      expect(result.value).toMatchObject({ kind: "ready", fresh, mode: "resume", registration: { kind: "registered" } });
      expect(existsSync(join(deps.cwd, note))).toBeFalse();
    }, timeout);

    interruptions(deletedRepo, interruptedRepo, ports);
    bindingChecks(checkout(create), ports);
  });
}

function interruptions(deleted: () => TestRepo, interrupted: () => TestRepo, ports: Ports) {
  test("a deleted note still means there was previous work", async () => {
    const repo = deleted();
    repo.write(note, "interrupted");
    repo.commitAll("first handoff");
    rmSync(join(repo.dir, note));
    const op = publish(repo, "branch");
    const deps = ports(repo, claimant, op.generation);
    const before = repo.git("ls-remote", "origin");
    expect((await enterManaged(deps.cwd, { ...op, action: "execute" }, deps)).ok).toBeFalse();
    expect(repo.git("ls-remote", "origin")).toBe(before);
  }, timeout);

  test("a dangling ignored note at claim time leaves origin unchanged", async () => {
    const repo = interrupted();
    const op = publish(repo, "main");
    const deps = ports(repo, claimant, op.generation);
    const before = repo.git("ls-remote", "origin");
    const read = deps.claims.read;
    let reads = 0;
    deps.claims.read = async () => {
      const result = await read();
      if (++reads === 2) {
        repo.write(note, "");
        rmSync(join(repo.dir, note));
        symlinkSync("missing", join(repo.dir, note));
      }
      return result;
    };
    expect((await enterManaged(deps.cwd, { ...op, action: "execute" }, deps)).ok).toBeFalse();
    expect(reads).toBeGreaterThan(1);
    expect(existsSync(join(deps.cwd, claimPath))).toBeFalse();
    expect(repo.git("ls-remote", "origin")).toBe(before);
  }, timeout);
}

function bindingChecks(getRepo: () => TestRepo, ports: Ports) {
  let op: ReturnType<typeof publish>;
  beforeAll(() => { op = publish(getRepo(), "branch"); });
  test("a different source or native id cannot reuse the selection, even on the same checkout", async () => {
    const repo = getRepo();
    const deps = ports(repo, claimant, op.generation);
    const before = repo.git("ls-remote", "origin");
    deps.claims.read = async () => { throw Error("unexpected managed read"); };
    for (const expectedOwn of [{ ...claimant, source: claudeSource }, { ...claimant, id: "other" }]) {
      const result = await enterManaged(deps.cwd, { ...op, action: "execute" }, { ...deps, expectedOwn });
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("initiating session changed") });
    }
    expect(repo.git("ls-remote", "origin")).toBe(before);
  }, timeout);

  test("pack preparation follows confirmation validation and precedes the final checkout check", async () => {
    const repo = getRepo();
    const deps = ports(repo, claimant, op.generation);
    const request = { ...op.target, mode: "resume" } as const;
    const start = await managedPickup(deps.cwd, request, deps.claims);
    if (!start.ok || start.value.kind !== "orientation" || !start.value.confirmation) throw Error("missing orientation");
    const { confirmation } = start.value;
    const rendered: string[] = [];
    const invalid = { ...request, confirmation: { ...confirmation, head: "c".repeat(40) } };
    expect((await managedPickup(deps.cwd, invalid, deps.claims, () => { rendered.push("invalid"); })).ok).toBeFalse();
    const result = await managedPickup(deps.cwd, { ...request, confirmation }, deps.claims, (pickup, plan, inputs) => {
      rendered.push(pickup.kind, plan.phase.id, plan.state.spec.name, inputs.base.sha);
      repo.write("untracked", "late edit");
    });
    expect(rendered).toEqual(["ready", "1", "alpha", op.target.head]);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("preserve local work") });
  }, timeout);
}
