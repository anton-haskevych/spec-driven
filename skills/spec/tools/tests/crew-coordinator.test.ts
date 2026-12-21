import { coordinate } from "../crew/coordinator";
import { withControl } from "../commands/crew/controller";
import { readIfPresent } from "../claims/atomic-file";
import { newRunFile, transferOwner } from "../crew/run-state";
import { issueGrant } from "../crew/run-authority";
import { enrolled } from "./machine-fixture";
import { expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync } from "node:fs";
import { watch } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createTree } from "./tree";
import { ensureCoordinator, confirmedCoordinator } from "../crew/coordinator-process";
import { inspectCandidate } from "../runtime/codex/candidate";
import { unwrap } from "./crew-tick-fixture";

test("concurrent launchers accept only the confirmed instance of the current package", async () => {
  const tree = createTree("cc-");
  const home = realpathSync(tree.root);
  const dir = join(home, ".spec-driven", "crew");
  const assets = unwrap(inspectCandidate(join(import.meta.dir, "../../../..")));
  try {
    const start = () => ensureCoordinator(dir, assets, { HOME: home, PATH: process.env.PATH });
    const replies = await Promise.all([start(), start()]);
    const winner = replies.find(Boolean);
    expect(winner).toBeDefined();
    expect(replies.every(answer => !answer || answer.nonce === winner!.nonce)).toBeTrue();
    expect(await start()).toEqual(winner);
    const file = join(dir, "coordinator.json");
    const saved = readFileSync(file, "utf8");
    expect(await confirmedCoordinator(dir, { ...assets, revision: "other" })).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(saved);
    expect(existsSync(join(dir, "c.sock"))).toBeTrue();
    for await (const _event of watch(dir, { signal: AbortSignal.timeout(8000) })) {
      if (!existsSync(file)) break;
    }
    expect(existsSync(file)).toBeFalse();
    expect(existsSync(join(dir, "c.sock"))).toBeFalse();
  } finally { tree.cleanup(); }
}, 12000);

test("a blocked repository does not delay the next enrolled run or start a second copy of itself", async () => {
  const tree = createTree();
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const calls: string[] = [];
  let live = true;
  try {
    const root = realpathSync(tree.root);
    const repositories = ["a", "b"].map(name => join(root, name));
    for (const repository of repositories) mkdirSync(repository);
    const index = enrolled(root, repositories);
    const revision = "sha256:" + "a".repeat(64);
    for (const repository of repositories) {
      const path = join(repository, "spec-board/crew/run-alpha.md");
      mkdirSync(dirname(path), { recursive: true });
      const store = { path, read: () => readIfPresent(path), write: (text: string) => writeFileSync(path, text) };
      const text = newRunFile({ spec: "alpha", overseer: "owner", runner: "runner", started: "then",
        caps: { workers: 3, babysitters: 2 } });
      const binding = { repository, checkout: repository, machine: index.machine, epoch: index.epoch,
        revision, runtime: "claude" as const, generation: "a".repeat(64) };
      const run = issueGrant(transferOwner(text, "owner", index.machine)!, binding, { job: "one", key: "first", phase: "1" });
      await withControl(store, undefined, undefined, () => store.write(run));
    }
    const task = coordinate(root, revision, () => live, async target => {
      calls.push(target.path);
      if (target.path.startsWith(repositories[0]! + "/")) await first.promise;
      else second.resolve();
    });
    try {
      await second.promise;
      expect(calls).toEqual(repositories.map(repository => join(repository, "spec-board/crew/run-alpha.md")));
    } finally { live = false; first.resolve(); await task; }
  } finally { tree.cleanup(); }
});
