import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { AsyncRunner, Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { recoverManagedEntry } from "../runtime/codex/entry-recovery";
import { managedEdit } from "../runtime/codex/managed-edit";
import { enterManaged } from "../runtime/codex/managed-entry";
import { successFile, type EntryOperation } from "../runtime/codex/managed-entry-intent";
import type { EditDeps } from "../runtime/managed-edit";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

export function recoveryChecks(create: (prefix: string) => TestRepo, base: Runner, git: AsyncRunner) {
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  describe.each(["branch", "main"] as const)("lost entry reply with docs %s", (docs) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("entry-recovery-"); });
    afterAll(() => repo.cleanup());

    test("only the original active caller can recover the same receipt without new writes", async () => {
      const start = fixture(repo, docs);
      const own = docs === "branch" ? claimant : { ...claimant, source: claudeSource };
      let pushes = 0;
      const runner: Runner = { run(argv, options) {
        if (argv.includes("push")) pushes++;
        return base.run(argv, options);
      } };
      const { cwd, claims, board } = ports(repo, own, start.generation, { runner, asyncRunner });
      const request = async (): Promise<EntryOperation> => {
        if (docs === "branch") return { ...start, action: "execute" };
        const orient = { ...start, action: "resume", orientationTurn: "original" } as const;
        const result = await enterManaged(cwd, orient, { claims, board });
        if (!result.ok || result.value.kind !== "orientation" || !result.value.confirmation) throw Error("missing orientation");
        return { ...orient, action: "confirm", confirmed: true, confirmation: result.value.confirmation };
      };
      const op = await request();
      const original = await enterManaged(cwd, op, { claims, board });
      if (!original.ok) throw Error(original.reason);
      if (original.value.kind !== "ready") throw Error("missing execution");
      const { receipt, intent } = original.value;
      const path = successFile(intent.file);
      const proof = readFileSync(path, "utf8");
      const mirror = readFileSync(join(cwd, claimPath), "utf8");
      const before = repo.git("ls-remote", "origin");
      const writes = pushes;
      const lease = join(cwd, ".git/spec-board/workspace.lock");
      let leased = false;
      const deps: EditDeps = {
        ...claims, installations: board.installations, inspectCandidate: board.inspectCandidate,
        async read() {
          const fresh = await claims.read();
          leased = existsSync(lease);
          if (fresh.ok) fresh.value.snapshot.sessions = fresh.value.snapshot.sessions.map((s) => ({ ...s, status: "busy" }));
          return fresh;
        },
      };
      const refuse = async (request = op, actor = deps) => {
        const result = await recoverManagedEntry(cwd, request, actor);
        expect(result.ok).toBeFalse();
        expect("value" in result).toBeFalse();
        expect(existsSync(lease)).toBeFalse();
      };
      expect((await enterManaged(cwd, op, { claims, board })).ok).toBeFalse();
      const recovered = await recoverManagedEntry(cwd, JSON.parse(JSON.stringify(op)), deps);
      if (!recovered.ok) throw Error(recovered.reason);
      expect(JSON.stringify(recovered.value)).toBe(JSON.stringify(receipt));
      expect(leased).toBeTrue();
      expect(await recoverManagedEntry(cwd, op, deps)).toEqual(recovered);
      const verified = await managedEdit(cwd, op, recovered.value, deps, () => ({ ok: true, value: true }));
      expect(verified.ok).toBeTrue();
      expect(proof).not.toContain(receipt.binding);
      await refuse({ ...op, generation: crypto.randomUUID() });
      await refuse({ ...op, target: { ...op.target, head: "e".repeat(40) } });
      await refuse({ ...start, action: "resume" });
      await refuse(op, { ...deps, own: { ...own, id: "another" } });
      await refuse(op, { ...deps, own: { ...own, source: { ...own.source, key: "foreign" } } });
      await refuse(op, { ...deps, holder: { ...deps.holder, host: "other" } });
      await refuse(op, { ...deps, read: claims.read });
      const writer = join(cwd, ".git/spec-board/writer-floor.json");
      const floor = readFileSync(writer, "utf8");
      writeFileSync(writer, floor.replace(op.generation, crypto.randomUUID()));
      await refuse();
      writeFileSync(writer, floor);
      repo.write("untracked", "preserve local work");
      await refuse();
      expect(readFileSync(join(cwd, "untracked"), "utf8")).toBe("preserve local work");
      rmSync(join(cwd, "untracked"));
      if (op.action === "confirm") {
        await refuse({ ...op, orientationTurn: "later" });
        await refuse({ ...op, confirmation: { ...op.confirmation, recordHead: "b".repeat(40) } });
        await refuse({ ...start, action: "execute" });
      }
      const legacy = JSON.stringify({ schema: 1, digest: JSON.parse(proof).digest });
      writeFileSync(path, legacy);
      await refuse();
      expect((await managedEdit(cwd, op, receipt, deps, () => ({ ok: true, value: true }))).ok).toBeTrue();
      rmSync(path);
      await refuse();
      symlinkSync(intent.file, path);
      await refuse();
      rmSync(path);
      writeFileSync(path, proof.replace(receipt.nonce, crypto.randomUUID()));
      await refuse();
      writeFileSync(path, proof);
      await refuse(op, { ...deps, async read() {
        const fresh = await deps.read();
        writeFileSync(path, legacy);
        return fresh;
      } });
      expect(readFileSync(path, "utf8")).toBe(legacy);
      writeFileSync(path, proof);
      repo.write(claimPath, mirror.replace(String(original.value.expected.local?.record.claimGeneration), crypto.randomUUID()));
      await refuse();
      repo.write(claimPath, mirror);
      expect(repo.git("ls-remote", "origin")).toBe(before);
      const ref = docs === "branch" ? claimRef(start.target.spec, start.target.phase) : RECORD_REF;
      await refuse(op, { ...deps, async read() {
        const fresh = await deps.read();
        repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
        return fresh;
      } });
      expect(repo.git("ls-remote", "origin", ref)).toBe("");
      expect(pushes).toBe(writes);
      expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(mirror);
      expect(readFileSync(path, "utf8")).toBe(proof);
      expect(readFileSync(intent.file, "utf8")).toBe(intent.text);
      expect(repo.git("status", "--porcelain")).toBe("");
    }, 90_000);
  });
}
