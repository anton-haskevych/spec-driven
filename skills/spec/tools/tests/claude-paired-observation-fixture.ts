import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runManagedStatus } from "../commands/managed-status";
import { routeClaudeObservation } from "../runtime/claude/paired-observation";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { dispatchClaude } from "../runtime/claude/published-status";
import { legacyClaudeRef } from "../sessions/own";

export async function checkPairedObservations(cwd: string, deps: ClaudePairedDeps) {
  const ordinary = async (): Promise<string> => { throw Error("unexpected legacy read"); };
  const read = (request: string) => {
    const args = ["context", request];
    return dispatchClaude(cwd, args, () => routeClaudeObservation(cwd, args, ordinary, deps),
      (dir, runtime, target) => runManagedStatus(dir, runtime, target, {
        own: legacyClaudeRef("namesake"), common: join(cwd, ".git"), deps: deps.managed,
      }));
  };
  const direct = (args: string[]) => routeClaudeObservation(cwd, args, ordinary, {
    ...deps, capture: { ...deps.capture, entry: () => {
      const entry = deps.capture.entry();
      return { ...entry, argv: [...entry.argv.slice(0, 2), ...args] };
    } },
  });
  const progress = join(cwd, "docs/specs/checkout/progress.md");
  const original = readFileSync(progress, "utf8");
  const local = original.replace("Phase 4 — Free", "Phase 4 — Unpublished");
  writeFileSync(progress, local);
  try {
    const status = await read("status checkout phase 4\n");
    assert.match(status, /^Workflow: paired-observation/);
    assert.match(status, /Checkout files include local edits/);
    assert.match(status, /4 — Unpublished/);
    assert.doesNotMatch(status, /Picked:|Stage A|Suggested next chunk/);
    assert.match(await read("status"), /4 — Unpublished/);
    const published = await read("status checkout 4 --published");
    assert.match(published, /origin\/feat\/checkout/);
    assert.match(published, /4 — Free/);
    assert.doesNotMatch(published, /Unpublished|paired-observation/);
    assert.match(await read("list"), /spec board/);
    const lane = await read("list ready --local");
    assert.match(lane, /Cached board data only/);
    assert.match(lane, /READY/);
    assert.doesNotMatch(lane, /IN FLIGHT/);
    assert.match(await read("list table checkout"), /checkout/);
    const table = JSON.parse(await direct(["list", "table", "checkout", "--json"]));
    assert.equal(table.specs.length, 1);
    const board = JSON.parse(await direct(["board", "ready", "--for", "me", "--json", "--local"]));
    assert.equal(board.board.base.mode, "local");
    await assert.rejects(routeClaudeObservation(cwd, ["board", "ready"], ordinary, deps), /writer protection:/);
    await assert.rejects(read("status checkout 2 extra"), /writer protection:/);
    await assert.rejects(read("list --unknown"), /writer protection:/);
    assert.equal(readFileSync(progress, "utf8"), local);
  } finally {
    writeFileSync(progress, original);
  }
}
