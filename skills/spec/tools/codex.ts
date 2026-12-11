#!/usr/bin/env bun
import { join } from "node:path";
import { parseInvocation } from "./runtime/codex/invocation";
import { systemAsyncRunner, systemRunner } from "./core/run";
import { findSpecs } from "./core/spec-folders";
import { inspectCandidate } from "./runtime/codex/candidate";
import { runCodexEntry } from "./runtime/codex/entry";
import { probeCodex } from "./runtime/codex/probe";
import { connectReadOnly } from "./runtime/codex/transport";

async function main(): Promise<void> {
  const args = Bun.argv.slice(2);
  const assets = inspectCandidate(join(import.meta.dir, "../../.."));
  if (!assets.ok) throw new Error(assets.reason);
  if (args.length === 1 && args[0] === "--assets") {
    console.log(JSON.stringify(assets.value));
    return;
  }
  const cwd = process.cwd();
  const invocation = parseInvocation(args, assets.value.root, (name) => findSpecs(cwd, name).length > 0);
  const result = await runCodexEntry({ ...invocation, cwd }, {
    env: process.env, assets: assets.value, runner: systemRunner, now: () => new Date().toISOString(),
    observe: (request) => probeCodex(request, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: new Date().toISOString() }),
  });
  console.log(result.ok ? result.value : `native entry: ${result.reason}`);
  if (!result.ok) process.exitCode = 1;
}

if (import.meta.main) {
  try { await main(); }
  catch (cause) {
    console.log(`native entry: ${cause instanceof Error ? cause.message : String(cause)}`);
    process.exitCode = 1;
  }
}
