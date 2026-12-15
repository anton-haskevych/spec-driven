#!/usr/bin/env bun
import { ordinaryCrew } from "./runtime/codex/ordinary-crew";
import { join } from "node:path";
import { buildRuntimeBoard } from "./board/runtime-board";
import { contextCommand } from "./context/request";
import { isPlanningMode } from "./runtime/workflow-capabilities";
import { ordinaryPlanning } from "./runtime/codex/ordinary-planning";
import { ordinaryRequest, parseInvocation, parseObservationInvocation } from "./runtime/codex/invocation";
import { systemAsyncRunner, systemRunner } from "./core/run";
import { findSpecs } from "./core/spec-folders";
import { inspectCandidate } from "./runtime/codex/candidate";
import { runCodexEntry, type CodexEntryDeps } from "./runtime/codex/entry";
import { runCodexObservation } from "./runtime/codex/observe";
import { connectPickup } from "./runtime/codex/pickup-native";
import { writerReadiness } from "./runtime/codex/writer-readiness";
import { probeCodex } from "./runtime/codex/probe";
import { connectReadOnly } from "./runtime/codex/transport";

export function runCodexCommand(args: string[], cwd: string, deps: CodexEntryDeps) {
  // Trial fixtures opt into their own bounded command vocabulary. An ordinary
  // crew never selects that implementation based on the repository or remote.
  if (args[0] === "--trial-crew") args = args.slice(1);
  else if (!deps.crew && !args.slice(0, args.indexOf("--") < 0 ? args.length : args.indexOf("--")).includes("--legacy-project")) {
    const input = ordinaryRequest(args, deps.assets.root);
    const { mode, args: words } = contextCommand([input.alias ?? "", input.request]);
    return isPlanningMode(mode)
      ? ordinaryPlanning(input, mode, words, cwd, deps)
      : ordinaryCrew(input, cwd, deps);
  }
  const parsed = parseInvocation(args, deps.assets.root, name => findSpecs(cwd, name).length > 0);
  return runCodexEntry({ cwd, ...parsed }, deps);
}

async function main(): Promise<void> {
  const args = Bun.argv.slice(2);
  const assets = inspectCandidate(join(import.meta.dir, "../../.."));
  if (!assets.ok) throw new Error(assets.reason);
  if (args.length === 1 && args[0] === "--assets") {
    console.log(JSON.stringify(assets.value));
    return;
  }
  const cwd = process.cwd();
  if (args[0] === "--recover-writers") {
    const [, action, reply] = args;
    if ((action !== "rebind" && action !== "rollback") || args.length > 3 || (reply !== undefined && reply !== "--reply"))
      throw Error("expected rebind or rollback and an optional --reply");
    const { nativeRebind } = await import("./runtime/codex/native-rebind");
    const result = await nativeRebind(reply ? "reply" : "question", action);
    if (!result.ok) throw Error(result.reason);
    if (!reply) console.log(result.value);
    else console.log(action === "rebind" ? "Current installations verified. The local writer record was updated."
      : "Claude-only writing restored in this checkout.");
    return;
  }
  if (args[0] === "--check-hosts") {
    if (args.length !== 1) throw Error("use --check-hosts alone");
    const report = await writerReadiness(cwd, "codex");
    if (!report.ok) throw Error(report.reason);
    console.log(report.value);
    return;
  }
  const deps: CodexEntryDeps = {
    connectPickup, env: process.env, assets: assets.value, runner: systemRunner, now: () => new Date().toISOString(),
    observe: (request) => probeCodex(request, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: new Date().toISOString() }),
  };
  const result = args[0] === "--observe"
    ? await runCodexObservation({ cwd, ...parseObservationInvocation(args.slice(1), assets.value.root) }, { ...deps, asyncRunner: systemAsyncRunner, buildRuntimeBoard })
    : await runCodexCommand(args, cwd, deps);
  if (!result.ok) throw new Error(result.reason);
  console.log(result.value);
}

if (import.meta.main) {
  try { await main(); }
  catch (cause) {
    const reason = `native entry: ${cause instanceof Error ? cause.message : String(cause)}`;
    const json = Bun.argv[2] === "--observe" && Bun.argv.slice(3).includes("--json");
    console.log(json ? JSON.stringify({ board: null, error: reason }) : reason);
    process.exitCode = 1;
  }
}
