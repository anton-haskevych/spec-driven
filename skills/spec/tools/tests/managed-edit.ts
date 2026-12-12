import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedOwnership } from "../commands/managed-ownership";
import type { AsyncRunner, Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { enterManaged } from "../runtime/codex/managed-entry";
import { managedEdit } from "../runtime/codex/managed-edit";
import { fileHandoffNote } from "../runtime/managed-edit";
import { claimDeps, claimPath, target } from "./claims-managed-fixture";
import { receiptChecks } from "./entry-success";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

const note = "docs/specs/alpha/in-flight/phase-1.md";
const claim = claimRef("alpha", "1");

export function managedEditChecks(create: (prefix: string) => TestRepo, runner: Runner, git: AsyncRunner) {
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  describe.each(["main", "branch"] as const)("managed edit with docs %s", (docs) => {
    let repo: TestRepo;
    let peer: string;
    beforeAll(() => {
      repo = create("edit-");
      if (docs === "branch") peer = repo.clone("takeover").dir;
    });
    afterAll(() => repo.cleanup());
    test("fences local writes and retains the original handoff", async () => {
      const start = fixture(repo, docs);
      const own = docs === "main" ? { ...claimant, source: claudeSource } : claimant;
      const { cwd, claims, board } = ports(repo, own, start.generation, { runner, asyncRunner });
      const deps = { ...claims, installations: board.installations, inspectCandidate: board.inspectCandidate };
      const operation = async () => {
        if (docs === "branch") return { ...start, action: "execute" } as const;
        const orientation = await enterManaged(cwd, { ...start, action: "resume" }, { claims, board });
        if (!orientation.ok || orientation.value.kind !== "orientation" || !orientation.value.confirmation)
          throw Error("missing orientation");
        return { ...start, action: "confirm", confirmed: true, confirmation: orientation.value.confirmation } as const;
      };
      const op = await operation();
      const entry = await enterManaged(cwd, op, { claims, board });
      if (!entry.ok) throw Error(entry.reason);
      if (entry.value.kind !== "ready") throw Error("missing ready entry");
      const { intent, expected } = structuredClone(entry.value);
      const receipt = await receiptChecks(cwd, op, entry.value, deps);
      const mirror = readFileSync(join(cwd, claimPath), "utf8");
      const original = readFileSync(join(cwd, note), "utf8");
      const before = repo.git("ls-remote", "origin");
      const lease = join(cwd, ".git/spec-board/workspace.lock");
      const writer = join(cwd, ".git/spec-board/writer-floor.json");
      const floor = readFileSync(writer, "utf8");
      const refuse = async (changed = deps) => {
        let writes = 0;
        const result = await managedEdit(cwd, op, receipt, changed, () => {
          writes++;
          return { ok: true, value: true };
        });
        expect(result.ok).toBeFalse();
        expect(writes).toBe(0);
        expect(existsSync(lease)).toBeFalse();
      };

      await refuse({ ...deps, own: { ...own, source: { ...own.source, key: "other" } } });
      await refuse({ ...deps, own: { ...own, id: "someone-else" } });
      repo.write(claimPath, mirror.replace(String(expected.local?.record.claimGeneration), crypto.randomUUID()));
      await refuse();
      repo.write(claimPath, mirror);
      await refuse({ ...deps, read: async () => ({ ok: false, reason: "lost native reader" }) });
      await refuse({ ...deps, read: async () => {
        const read = await deps.read();
        if (read.ok) read.value.snapshot.coverage = [];
        return read;
      } });
      writeFileSync(intent.file, "interrupted");
      await refuse();
      writeFileSync(intent.file, intent.text);
      await refuse({ ...deps, read: async () => {
        const read = await deps.read();
        writeFileSync(writer, floor.replace(op.generation, crypto.randomUUID()));
        return read;
      } });
      writeFileSync(writer, floor);
      expect(repo.git("ls-remote", "origin")).toBe(before);

      repo.write("src/alpha.ts", "first local edit");
      repo.commitAll("advance in this session");
      repo.write("src/alpha.ts", "uncommitted");
      const edited = await managedEdit(cwd, op, entry, deps, (ctx) => {
        expect(existsSync(lease)).toBeTrue();
        expect(existsSync(join(cwd, claimPath + ".lock"))).toBeTrue();
        return fileHandoffNote("Next steps.\n")(ctx);
      });
      if (!edited.ok) throw Error(edited.reason);
      expect(readFileSync(join(cwd, note), "utf8")).toBe("Next steps.\n");
      expect(repo.git("ls-remote", "origin")).toBe(before);

      repo.write(note, original);
      let winner: string | undefined;
      await refuse({ ...deps, read: async () => {
        const read = await deps.read();
        if (docs === "main") repo.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
        else {
          const taken = await managedOwnership(peer, { ...target, action: "takeover", expected: { ...expected, local: undefined } }, {
            ...claimDeps(peer, runner, true, { ...claimant, source: claudeSource }), verifyWriter: (verify) => verify(),
          });
          if (!taken.ok) throw Error(taken.reason);
          winner = repo.git("ls-remote", "origin", claim);
        }
        return read;
      } });
      if (docs === "main") expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
      else {
        if (!winner) throw Error("takeover did not land");
        expect(winner).toContain(claim);
        expect(winner).not.toBe(expected.remote?.sha + "\t" + claim);
        expect(repo.git("ls-remote", "origin", claim)).toBe(winner);
      }
      expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(mirror);
      expect(readFileSync(join(cwd, "src/alpha.ts"), "utf8")).toBe("uncommitted");
      expect(readFileSync(intent.file, "utf8")).toBe(intent.text);
      expect(entry.value.expected).toEqual(expected);
    }, 90_000);
  });
}
