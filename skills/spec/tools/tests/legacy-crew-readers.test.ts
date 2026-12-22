import { afterEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { writeReleased } from "../crew/launch-released";
import { newRunFile, withLaunched } from "../crew/run-state";
import { reserveWorker, type ReservationContext } from "../crew/reservations";
import { forgetOwner, recordOwner } from "../workspaces/abandoned-lock";
import { withLegacyLease } from "../workspaces/coordination";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { participant } from "./fixtures/runtime-2.96.0/crew/machine-participants";
import { parseRunFile } from "./fixtures/runtime-2.96.0/crew/run-state";
import { withLegacyLease as oldWriter, withWorkspaceLease as oldLease } from "./fixtures/runtime-2.96.0/workspaces/coordination";
import manifest from "./fixtures/runtime-2.96.0/manifest.json";
import { unwrap } from "./crew-tick-fixture";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree?.cleanup());

test("the frozen files are the 2.96.0 source once their imports are put back", async () => {
  for (const file of manifest.files) {
    let source = await Bun.file(join(import.meta.dir, "fixtures/runtime-2.96.0", file.path)).text();
    for (const entry of file.imports) source = source.replaceAll(`from "${entry.relocated}"`, `from "${entry.original}"`);
    expect(Bun.CryptoHasher.hash("sha256", source, "hex"), file.path).toBe(file.sha256);
  }
});

test("2.96.0 reads a crew folder that holds a closed launch", async () => {
  tree = createTree("legacy-crew-");
  const repository = join(realpathSync(tree.root), ".git");
  mkdirSync(repository);
  const identity = { repository, run: "run.md", generation: "g" };
  const ctx: ReservationContext = { ...identity, projectDir: tree.root, runner: gitStub({ commonDir: repository }),
    refresh: async () => ({ ok: true, value: { ...identity, capsAfterUnreservedWork: { workers: 2, babysitters: 1 }, otherMachineWorkers: 0 } }) };
  const target = { kind: "execute", spec: "alpha", id: "1" } as const;
  const worker = unwrap(await reserveWorker(ctx, { target, machine: "mac", user: "anton", source: CLAUDE_CODE_SOURCE, cwd: "/work/alpha",
    revision: "sha256:" + "a".repeat(64) }));
  const entry = { id: "abcdef12", title: "alpha execute 1", at: "then" };
  const run = withLaunched(newRunFile({ runner: "anton", started: "then", overseer: "o", caps: { workers: 2, babysitters: 1 } }), [entry]);
  tree.write(".git/spec-board/crew/run.md", run);
  writeReleased(repository, { schemaVersion: 1, launchKey: "closed", target, run: "run.md", cwd: "/work/alpha", source: CLAUDE_CODE_SOURCE,
    session: "abcdef12-1", at: "2026-12-21T14:10:00-08:00" });
  expect(participant(repository, true)).toMatchObject({ workers: [worker], launches: [entry], claims: [] });
  expect(parseRunFile(run).launched).toEqual([entry]);
});

test("2.96.0 ignores lock records and still respects the locks", async () => {
  tree = createTree("legacy-locks-");
  const repository = realpathSync(tree.root);
  const git = gitStub({ commonDir: repository });
  const old = () => oldLease(repository, git, async verify => verify());
  const inside = await withLegacyLease(repository, git, async () => ({ ok: true, value: (await old()).ok }));
  expect(inside).toEqual({ ok: true, value: false });
  const nonce = crypto.randomUUID();
  recordOwner(join(repository, "spec-board"), nonce);
  expect(await old()).toEqual({ ok: true, value: true });
  expect(await oldWriter(repository, git, async () => ({ ok: true, value: true }))).toEqual({ ok: true, value: true });
  forgetOwner(join(repository, "spec-board"), nonce);
});
