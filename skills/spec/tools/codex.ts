#!/usr/bin/env bun
import { ordinaryCrew } from "./runtime/codex/ordinary-crew";
import { localGit } from "./core/local-git";
import { join } from "node:path";
import { buildRuntimeBoard } from "./board/runtime-board";
import { ordinaryContext, localReport, simpleRead } from "./runtime/codex/ordinary-context";
import { ordinaryWork } from "./runtime/codex/ordinary-work";
import { resolveIdentity } from "./runtime/resolve-identity";
import { LOCAL_CODEX } from "./runtime/sessions";
import { isPlanningMode } from "./runtime/workflow-capabilities";
import { ordinaryPlanning } from "./runtime/codex/ordinary-planning";
import { shortInvocation, parseOrdinary, parseInvocation, parseObservationInvocation } from "./runtime/codex/invocation";
import { systemAsyncRunner, systemRunner } from "./core/run";
import { findSpecs } from "./core/spec-folders";
import { inspectCandidate } from "./runtime/codex/candidate";
import { runCodexEntry, type CodexEntryDeps } from "./runtime/codex/entry";
import { runCodexObservation } from "./runtime/codex/observe";
import { connectPickup } from "./runtime/codex/pickup-native";
import { writerReadiness } from "./runtime/codex/writer-readiness";
import { probeCodex } from "./runtime/codex/probe";
import { connectReadOnly } from "./runtime/codex/transport";

type Parsed = ReturnType<typeof parseOrdinary>;

async function read(input: Parsed, cwd: string, root: string, deps: Pick<CodexEntryDeps, "runner" | "env">) {
  const identity = resolveIdentity({ env: deps.env, sources: [LOCAL_CODEX] });
  if (!identity.ok) return identity;
  const runner = localGit(deps.runner);
  return input.mode === "resume" ? ordinaryContext(input, cwd, root, runner, identity.value)
    : localReport(input, cwd, runner, identity.value);
}

function ordinary(input: Parsed, cwd: string, deps: CodexEntryDeps) {
  if (input.revision && input.revision !== deps.assets.revision) throw Error("Plugin revision changed. Refresh the selected skill.");
  if (simpleRead(input)) return read(input, cwd, deps.assets.root, deps);
  const request = { ...input, revision: input.revision ?? deps.assets.revision };
  if (input.mode === "support" || isPlanningMode(input.mode)) return ordinaryPlanning(request, input.mode, input.words, cwd, deps);
  if (input.mode === "oversee-crew") return ordinaryCrew(request, cwd, deps);
  if (input.mode === "status" && input.words.includes("--published") && !input.positionals.length)
    return runCodexObservation({ cwd, revision: request.revision, command: ["status", ...input.words] },
      { ...deps, asyncRunner: systemAsyncRunner, buildRuntimeBoard });
  return ordinaryWork(request, cwd, deps);
}

function standard(args: string[]) {
  return shortInvocation(args) || !args.slice(0, args.indexOf("--") < 0 ? args.length : args.indexOf("--")).includes("--legacy-project");
}

export function runCodexCommand(args: string[], cwd: string, deps: CodexEntryDeps) {
  if (standard(args)) return ordinary(parseOrdinary(args, deps.assets.root), cwd, deps);
  const parsed = parseInvocation(args, deps.assets.root, name => findSpecs(cwd, name).length > 0);
  return runCodexEntry({ cwd, ...parsed }, deps);
}

async function main(): Promise<void> {
  const args = Bun.argv.slice(2);
  const root = join(import.meta.dir, "../../..");
  const input = (shortInvocation(args) || args[0] === "--skill" || args[0] === "--request" || args[0] === "--revision") && standard(args)
    ? parseOrdinary(args, root) : undefined;
  if (input && !input.revision && simpleRead(input)) {
    const result = await read(input, process.cwd(), root, { runner: systemRunner, env: process.env });
    if (!result.ok) throw Error(result.reason);
    console.log(result.value);
    return;
  }
  const assets = inspectCandidate(root);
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
    : await (input ? ordinary(input, cwd, deps) : runCodexCommand(args, cwd, deps));
  if (!result.ok) throw new Error(result.reason);
  if (input && !input.revision && shortInvocation(args)) console.error(JSON.stringify(assets.value));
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
