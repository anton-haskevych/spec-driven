import { expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { watch } from "node:fs/promises";
import { join } from "node:path";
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
