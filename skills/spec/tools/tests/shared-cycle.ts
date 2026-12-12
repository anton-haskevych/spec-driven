import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AsyncRunner, Runner } from "../core/run";
import { managedEdit } from "../runtime/codex/managed-edit";
import { enterManaged } from "../runtime/codex/managed-entry";
import { runSharedCycle, type SharedCycleDeps } from "../runtime/codex/shared-cycle";
import { syncEntry } from "../runtime/codex/sync-entry";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { sharedHandoffChecks } from "./shared-handoff";
import { cannedGh } from "./stub-runner";

export function sharedCycleChecks(create: (prefix: string) => TestRepo, runner: Runner, git: AsyncRunner) {
  sharedHandoffChecks(create, runner, git);
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  describe.each(["branch", "main"] as const)("private shared cycle with docs %s", (docs) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("shared-cycle-"); });
    afterAll(() => repo.cleanup());
    test("separate requests retain the original actor, approval, target and held file note", async () => {
      const op = fixture(repo, docs);
      if (docs === "main") {
        for (const branch of ["main", op.target.branch]) {
          repo.git("checkout", "-q", branch);
          repo.write("docs/specs/alpha/in-flight/phase-1.md", "Published note.\n");
          repo.commitAll("publish the same note independently");
          repo.git("push", "-q", "origin", branch);
        }
      }
      const own = docs === "branch" ? { ...claimant, source: claudeSource } : claimant;
      const { cwd, board, claims } = ports(repo, own, op.generation, { runner, asyncRunner });
      const input = { ...op, target: { ...op.target, head: repo.git("rev-parse", "HEAD") },
        cwd, runtime: own.source.runtime, expectedOwn: own, args: ["alpha 1"],
        claudeRoot: "/claude", codexRoot: "/codex", revision: "fixture" };
      const deps: SharedCycleDeps = {
        runner,
        async codex({ cwd, managed }) {
          const { operation } = managed;
          return { ok: true, value: { ...managed, cwd, runtime: "codex",
            operation: operation.action === "resume" ? { ...operation, orientationTurn: "turn" } : operation } };
        },
        async claude(request) {
          if (request.kind !== "managed") throw Error("ordinary selection");
          return { ok: true, value: { kind: "managed", request: { ...request.managed, cwd, runtime: "claude" } } };
        },
        enter: ({ operation, expectedOwn }) => enterManaged(cwd, operation, { board, claims, expectedOwn }),
        sync: ({ operation }, prior) => syncEntry(cwd, operation, prior, claims),
        edit: ({ operation }, receipt, effect) => managedEdit(cwd, operation, receipt, {
          ...claims, installations: board.installations, inspectCandidate: board.inspectCandidate,
        }, effect),
      };
      if (docs === "main") {
        const before = repo.git("ls-remote", "origin");
        const orientation = await runSharedCycle({ ...input, action: "resume" }, deps);
        if (!orientation.ok || orientation.value.kind !== "orientation" || !orientation.value.syncReceipt)
          throw Error("missing sync receipt");
        expect(orientation.value.orientation).toBeUndefined();
        const { syncReceipt } = orientation.value;
        expect(Object.keys(syncReceipt).sort()).toEqual(["binding", "digest"]);
        const approval = { ...input, action: "sync", confirmed: true, syncReceipt } as const;
        expect((await runSharedCycle({ ...input, action: "confirm", confirmed: true, orientation: syncReceipt.binding }, deps)).ok).toBeFalse();
        for (const change of [{ syncReceipt: { ...syncReceipt, digest: "other" } }, { args: ["other"] },
          { expectedOwn: { ...own, id: "other" } }, { generation: crypto.randomUUID() }, { revision: "replaced" }]) {
          expect((await runSharedCycle({ ...approval, ...change }, deps)).ok).toBeFalse();
        }
        expect(repo.git("ls-remote", "origin")).toBe(before);
        const synced = await runSharedCycle(structuredClone(approval), deps);
        if (!synced.ok || synced.value.kind !== "reorient") throw Error("sync failed");
        const head = repo.git("rev-parse", "HEAD");
        expect(repo.git("show", "-s", "--format=%P", "HEAD")).toBe(input.target.head + " " + repo.git("rev-parse", "main"));
        expect(repo.git("ls-remote", "origin")).toBe(before.replace(input.target.head, head));
        expect(synced.value.target).toEqual({ ...input.target, head });
        expect((await runSharedCycle(approval, deps)).ok).toBeFalse();
        input.target.head = head;
      }
      const before = repo.git("ls-remote", "origin");
      const start = async () => {
        if (docs === "branch") return runSharedCycle({ ...input, action: "execute" }, deps);
        const first = await runSharedCycle({ ...input, action: "resume" }, deps);
        if (!first.ok || first.value.kind !== "orientation" || !first.value.orientation) throw Error("missing orientation");
        expect(first.value.pack).toContain("Stage A");
        expect(Object.keys(first.value).sort()).toEqual(["kind", "orientation", "pack"]);
        const approve = { ...input, action: "confirm", confirmed: true, orientation: first.value.orientation } as const;
        for (const change of [{ orientation: "another" }, { expectedOwn: { ...own, id: "other" } },
          { target: { ...op.target, head: "a".repeat(40) } }, { generation: crypto.randomUUID() }]) {
          expect((await runSharedCycle({ ...approve, ...change }, deps)).ok).toBeFalse();
        }
        expect(repo.git("ls-remote", "origin")).toBe(before);
        return runSharedCycle(approve, deps);
      };
      const entry = await start();
      if (!entry.ok) throw Error(entry.reason);
      if (entry.value.kind !== "ready") throw Error("missing execution");
      expect(Object.keys(entry.value).sort()).toEqual(["kind", "pack", "receipt"]);
      expect(JSON.stringify(entry.value.receipt)).not.toContain(cwd);
      const held = repo.git("ls-remote", "origin");
      expect(held).not.toBe(before);
      const note = join(cwd, "docs/specs/alpha/in-flight/phase-1.md");
      const request = { ...input, action: "file-note", receipt: entry.value.receipt, note: "Next steps.\n" } as const;
      repo.write("src/alpha.ts", "more code");
      repo.commitAll("advance without changing the held target");
      for (const change of [{ target: { ...op.target, head: repo.git("rev-parse", "HEAD") } },
        { receipt: { ...request.receipt, nonce: crypto.randomUUID() } }, { expectedOwn: { ...own, id: "other" } }]) {
        expect((await runSharedCycle({ ...request, ...change }, deps)).ok).toBeFalse();
        expect(readFileSync(note, "utf8")).toBe(docs === "main" ? "Published note.\n" : "Continue here.\n");
      }
      expect(await runSharedCycle(request, deps)).toEqual({ ok: true, value: { kind: "local-note" } });
      expect((await runSharedCycle({ ...request, note: "overwrite" }, deps)).ok).toBeFalse();
      expect(readFileSync(note, "utf8")).toBe(request.note);
      expect(repo.git("ls-remote", "origin")).toBe(held);
    }, 90_000);
  });
}
