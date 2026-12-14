import { parseJson } from "../core/json";
import { ranOutOfTime, systemAsyncRunner, systemRunner, type AsyncRunner } from "../core/run";
import { captureActiveClaude } from "../runtime/claude/active-capture";
import { confirmActiveClaudeAnswer, prepareActiveClaudeAnswer, validAnswerRequest } from "../runtime/claude/active-answer";
import { cardSourceText, confirmActiveClaudeCard, prepareActiveClaudeCard, validCardSourceRequest } from "../runtime/claude/active-card-source";
import { prepareActiveClaudeEnd, validEndRequest, type EndStage } from "../runtime/claude/active-board-end";
import { confirmActiveClaudeEnd, confirmActiveClaudeField, prepareActiveClaudeField } from "../runtime/claude/active-field";
import { confirmActiveClaudePlan, prepareActiveClaudePlan } from "../runtime/claude/active-plan";
import type { PlanWriterRefusal } from "../runtime/claude/active-plan-writer";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { validRequest } from "../runtime/codex/board-invocation-target";
import { fieldText, validFieldRequest } from "../runtime/codex/field-request-target";
import { connectReadOnly } from "../runtime/codex/transport";
import { defaultClaudeHome } from "../sessions/live";
import { procStartDirs } from "../sessions/procfs";
import { boardStream, denied } from "./installed-claude-board-stream";
import { guardPublication, noPullRequests, proofCatalogs } from "./installed-file-proof-catalogs";

function boardRequest(input: unknown) {
  if (validCardSourceRequest(input)) return input;
  if (validAnswerRequest(input)) return input;
  if (validEndRequest(input)) return input;
  if (validRequest(input) && (input.action === "join" || input.action === "edit")) return input;
  if (validFieldRequest(input) && input.action === "field") return input;
}

let stage: EndStage | "catalog" | "capture" | "stream" | undefined;

let writer: PlanWriterRefusal | undefined;
let listing: { attempt: number; started: number; elapsedMs?: number; code?: number; stderr?: boolean; timedOut?: boolean } | undefined;

function measured(runner: AsyncRunner): AsyncRunner {
  return { async run(argv, options) {
    const started = performance.now();
    const attempt = (listing?.attempt ?? 0) + 1;
    listing = { attempt, started };
    const result = await runner.run(argv, options);
    listing = { attempt, started, elapsedMs: Math.round(performance.now() - started), code: result.code,
      stderr: !!result.stderr, timedOut: ranOutOfTime(result) };
    return result;
  } };
}

function diagnostics() {
  if (!writer) return {};
  if (!listing) return { writer };
  const { started, elapsedMs, ...last } = listing;
  return { writer, listing: { ...last, pending: elapsedMs === undefined, elapsedMs: elapsedMs ?? Math.round(performance.now() - started) } };
}

async function run() {
  const env = process.env;
  const args = [env.PROOF_CODEX_HOME, env.PROOF_SOCKET, env.PROOF_CLAUDE_HOME, env.PROOF_REVISION, env.PROOF_ROOT];
  const { PROOF_ACTION: action, PROOF_STEP: step, PROOF_ROOT: root } = env;
  const request = boardRequest(parseJson(env.PROOF_BOARD_REQUEST ?? ""));
  if (env.CODEX_THREAD_ID || !root || env.PROOF_SOURCE !== "sdk" || !args.every((a): a is string => !!a)
    || !request || request.action !== action || (step !== "preview" && step !== "confirm")) return denied;
  const text = (await Bun.stdin.text()).replace(/\n$/, "");
  const command = request.action === "field" ? fieldText(request)
    : request.action === "card-source" ? cardSourceText(request)
    : request.action === "answer" ? "answer " + request.spec + " " + request.phase
    : (request.action === "edit" ? "update" : request.action) + " " + request.spec;
  if (text !== command) return denied;
  if (request.action === "end") stage = "catalog";
  const bound = await proofCatalogs(args, "claude");
  if (!bound) return denied;
  try {
    const { catalogs, key } = bound;
    noPullRequests();
    guardPublication(root, key, false);
    const home = defaultClaudeHome({});
    const deps: ClaudePairedDeps = {
      capture: { entry: () => ({ cwd: process.cwd(), argv: Bun.argv, main: Bun.main, env }),
        claudeHome: home, runner: systemRunner, marketplace: measured(catalogs.claude) },
      managed: { env, runner: systemRunner, asyncRunner: systemAsyncRunner, connect: connectReadOnly, claudeHome: home, startDirs: procStartDirs() },
      codex: catalogs.codex,
    };
    if (request.action === "end") stage = "capture";
    const active = await captureActiveClaude(AbortSignal.timeout(5000), deps.capture);
    if (!active.ok) return active;
    if (request.action === "end") stage = "stream";
    const proof = boardStream(active.value, { root, home, request, text, confirm: step === "confirm" });
    const report = (failure: PlanWriterRefusal) => { writer ??= failure; };
    const onRefusal = (failed: EndStage) => { stage = failed; };
    if (step === "confirm") {
      if (request.action === "card-source") return await confirmActiveClaudeCard(request, proof, deps, proof.read);
      if (request.action === "answer") return await confirmActiveClaudeAnswer(request, proof, deps, proof.read);
      if (request.action === "end") return await confirmActiveClaudeEnd(request, { ...proof, onRefusal }, deps, proof.read);
      if (request.action === "field") return await confirmActiveClaudeField(proof, deps, proof.read);
      return await confirmActiveClaudePlan(proof, deps, proof.read, report);
    }
    const result = request.action === "answer" ? await prepareActiveClaudeAnswer(request, deps, proof.read)
      : request.action === "card-source" ? await prepareActiveClaudeCard(request, deps, proof.read)
      : request.action === "end" ? await prepareActiveClaudeEnd(request, deps, proof.read, onRefusal)
      : request.action === "field" ? await prepareActiveClaudeField(request, deps, proof.read)
        : await prepareActiveClaudePlan(request, deps, proof.read, report);
    if (!result.ok) return result;
    return { ok: true, value: { kind: "proposal", question: result.value } } as const;
  } finally { bound.close(); }
}

const result = await run().catch(() => denied);
await Bun.write(Bun.stdout, JSON.stringify({ ...result, ...(!result.ok && stage && { stage }), ...(!result.ok && diagnostics()), proof: "controlled-sdk" }) + "\n");
process.exit(result.ok ? 0 : 1);
