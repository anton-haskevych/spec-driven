import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { AsyncRunner, Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { enterManaged } from "../runtime/codex/managed-entry";
import { syncEntry } from "../runtime/codex/sync-entry";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import type { fixture, ports } from "./managed-entry";
import { claimant } from "./runtime-claim-factories";
import { conflictChecks } from "./sync-conflict";

const timeout = 60_000;
const ref = claimRef("alpha", "1");

function published(repo: TestRepo, setup: typeof fixture) {
  const op = setup(repo, "main");
  const path = "docs/specs/alpha/in-flight/phase-1.md";
  const publish = () => {
    repo.write(path, "Published handoff.\n");
    repo.commitAll("handoff");
    repo.git("push", "-q", "origin", "HEAD");
    return repo.git("rev-parse", "HEAD");
  };
  const head = publish();
  repo.git("checkout", "-q", "main");
  const main = publish();
  repo.git("checkout", "-q", op.target.branch);
  const operation = { ...op, action: "resume", orientationTurn: "first", target: { ...op.target, head } } as const;
  return { operation, main };
}

export function syncEntryChecks(...fixtures: Parameters<typeof temporarySyncChecks>) {
  const [create, base, asyncRunner, setup, bind] = fixtures;
  conflictChecks({ create, base, asyncRunner, setup, bind });
  temporarySyncChecks(...fixtures);
}

function temporarySyncChecks(
  create: (prefix: string) => TestRepo, base: Runner, asyncRunner: AsyncRunner, setup: typeof fixture, bind: typeof ports,
) {
  describe.each(["normal", "stale", "claim", "sync", "release", "drift"] as const)("sync-only entry %s", (event) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("sync-entry-"); });
    afterAll(() => repo.cleanup());

    test("uses a temporary reservation and stops before confirmation, retaining uncertain effects", async () => {
      const { operation, main } = published(repo, setup);
      const { branch, head } = operation.target;
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const writes: string[] = [];
      const runner: Runner = { run(argv, options) {
        const result = base.run(argv, options);
        if (event === "drift" && argv[1] === "update-ref" && argv.includes("refs/heads/" + branch)) {
          const next = remote("commit-tree", main + "^{tree}", "-p", main, "-m", "late main");
          remote("update-ref", "refs/heads/main", next, main);
        }
        if (argv[1] === "push") {
          const effect = argv.includes(":" + ref) ? "release" : argv.some((arg) => arg.endsWith(":" + ref)) ? "claim" : "sync";
          writes.push(effect);
          if (effect === event) return { code: 1, stderr: "lost reply", stdout: "" };
        }
        return result;
      } };
      const deps = bind(repo, claimant, operation.generation, { runner, asyncRunner });
      const { cwd, claims } = deps;
      const orientation = await enterManaged(cwd, operation, deps);
      expect(orientation).toMatchObject({ ok: true, value: { kind: "orientation", syncPin: { main } } });
      const run = () => syncEntry(cwd, operation, orientation, claims);
      if (event === "stale") {
        const before = repo.git("ls-remote", "origin");
        expect((await syncEntry(cwd, operation, orientation, { ...claims, own: { ...claimant, id: "other" } })).ok).toBeFalse();
        expect((await syncEntry(cwd, { ...operation, generation: "other" }, orientation, claims)).ok).toBeFalse();
        expect((await syncEntry(cwd, { ...operation, orientationTurn: "other" }, orientation, claims)).ok).toBeFalse();
        const newer = await enterManaged(cwd, operation, deps);
        expect(newer.ok).toBeTrue();
        expect((await run()).ok).toBeFalse();
        expect(repo.git("ls-remote", "origin")).toBe(before);
        const moved = remote("commit-tree", main + "^{tree}", "-p", main, "-m", "different snapshot");
        remote("update-ref", "refs/heads/main", moved, main);
        expect((await syncEntry(cwd, operation, newer, claims)).ok).toBeFalse();
        expect(writes).toEqual([]);
        return;
      }
      const result = await run();
      expect(repo.git("ls-remote", "origin", RECORD_REF)).toBe("");
      const local = existsSync(join(cwd, claimPath));
      const origin = repo.git("ls-remote", "origin", ref);
      if (event !== "normal") {
        expect(result.ok).toBeFalse();
        expect(local).toBe(event !== "claim");
        expect(!!origin).toBe(event !== "release");
        if (event !== "claim") expect(result.partialClaim?.local?.claim.ref).toEqual(claimant);
        if (event === "release") expect(result.publishedHead).toBe(remote("rev-parse", branch));
        if (event === "sync") expect(repo.git("rev-parse", "HEAD")).toBe(head);
        if (event !== "claim") expect(remote("rev-parse", branch + "^1")).toBe(head);
        expect((await run()).ok).toBeFalse();
        expect(writes).toEqual(event === "claim" ? ["claim"] : event === "release" ? ["claim", "sync", "release"] : ["claim", "sync"]);
        return;
      }
      if (!result.ok) throw Error(result.reason);
      expect(result.value.kind).toBe("reorient");
      expect(local).toBeFalse();
      expect(origin).toBe("");
      expect(writes).toEqual(["claim", "sync", "release"]);
      expect(remote("rev-parse", branch)).toBe(result.value.target.head);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(repo.git("show", "-s", "--format=%P", "HEAD")).toBe(head + " " + main);
      const next = { ...operation, target: result.value.target };
      expect((await enterManaged(cwd, { ...next, action: "execute", orientationTurn: undefined }, deps)).ok).toBeFalse();
      expect(await enterManaged(cwd, { ...next, orientationTurn: "second" }, deps))
        .toMatchObject({ ok: true, value: { kind: "orientation", confirmation: { head: next.target.head } } });
      expect(writes).toEqual(["claim", "sync", "release"]);
    }, timeout);
  });
}
