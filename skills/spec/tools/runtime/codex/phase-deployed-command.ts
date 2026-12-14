import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { previewClaim } from "../../claims/managed";
import { managedBoard, type ManagedBoardDeps } from "../../commands/managed-board";
import type { CompletionRequest, ConfirmDeployment } from "../../commands/managed-completion";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { recordPortsOf, type GitSeams } from "../../core/git-seams";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { isCalendarDay } from "../../core/schedule";
import { SPEC_NAME } from "../../launch/title";
import { phaseDocPath } from "../../plan/kinds";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { readWriterGeneration } from "../writer-contract";
import { bindBoardInvocation, type BoardBinding } from "./board-invocation";
import { bindBoardWriter } from "./paired-board-writer";

const held = { ok: false, reason: "Verify the live phase, claim, deployment receipt and exact reply before recording deployment." } as const;
const unavailable = { ok: false, reason: "A verified receipt for an already completed deployment is required." } as const;
const previewStop = { ok: false, reason: "Deployment preview stops before commit." } as const;
const answer = "Yes, record this deployment";
type Stage = "question" | "reply";
type Receipt = Extract<ReturnType<ConfirmDeployment>, { ok: true }>["value"];
type Operation = Extract<CompletionRequest, { action: "deployed" }> & { generation: string };
type Outcome = { kind: "question"; finalAnswer: string } | { kind: "landed"; sha: string; notes: string[] };
export type DeploymentBinding = Pick<BoardBinding, "cwd" | "pin" | "file" | "saved" | "current" | "consume">
  & Pick<BoardBinding["active"], "matchesRequest" | "matchesQuestion" | "matchesAnswer">
  & { deps: ManagedBoardDeps; refresh(): Promise<boolean> };

async function nativeBinding(stage: Stage): Promise<DeploymentBinding | undefined> {
  const invocation = await bindBoardInvocation(stage);
  if (!invocation) return;
  const { input, active, cwd, common, holder } = invocation;
  const native = await invocation.deps.readers(cwd, "codex");
  if (!native.ok || native.value.common !== common || !isDeepStrictEqual(native.value.own, input.expectedOwn)
    || !isDeepStrictEqual(native.value.holder, holder)) return;
  const writer = await bindBoardWriter(input, ["spec"], { ...invocation.deps, readers: async () => native });
  if (!writer.ok || writer.scope.runtime !== "codex" || writer.scope.selectionId !== active.selectionId) return;
  const refresh = async () => (await active.refresh()).ok && invocation.current();
  return {
    ...invocation, refresh, matchesRequest: active.matchesRequest, matchesQuestion: active.matchesQuestion, matchesAnswer: active.matchesAnswer,
    deps: { ...writer.bound, async read() {
      const board = await native.value.read();
      return board.ok && isDeepStrictEqual(board.value.claudeProcesses, native.value.initialClaudeProcesses)
        && await refresh() ? board : held;
    } },
  };
}

function parse(args: readonly string[]) {
  if (!Array.isArray(args) || args.length !== 6 || args.some(arg => typeof arg !== "string")) return;
  const [name, action, spec, phase, flag, day] = args;
  if (name === "phase" && action === "deployed" && spec && SPEC_NAME.test(spec) && phase && isPhaseId(phase)
    && normalizePhaseHint(phase) === phase && flag === "--date" && day && isCalendarDay(day)) return { spec, phase, day };
}

async function target(binding: DeploymentBinding, spec: string, phase: string) {
  const { cwd, deps, pin } = binding;
  const { runner, own, holder, read } = deps;
  if (!holder || !read || own.source.runtime !== "codex") return held;
  return withWorkspaceLease(cwd, runner, async verifyLease => {
    const generation = readWriterGeneration({ ...deps, projectDir: cwd, verifyLease });
    if (!generation.ok) return generation;
    const observed = await read();
    if (!observed.ok) return observed;
    const { record } = observed.value.plans;
    if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return held;
    const phaseVersion = record.view.version(phaseDocPath(spec, phase));
    const claim = await previewClaim(cwd, { action: "release", spec, phase }, {
      own, holder, runner, verifyLease, read: async () => observed, now: () => deps.now().toISOString(),
    });
    if (!phaseVersion || !claim.ok || claim.value.originKey !== pin.originKey || !claim.value.remote
      || !claim.value.local || !binding.current()) return held;
    return { ok: true, value: { spec, phase, phaseVersion, recordHead: record.view.tip.sha,
      generation: generation.value, expected: claim.value } } as const;
  });
}

function proposal(binding: DeploymentBinding, args: readonly string[], operation: Operation, proof: Receipt) {
  const { cwd, pin, deps } = binding;
  const { spec, phase, day, recordHead } = operation;
  const evidence = proof.kind === "user-confirmed" ? "Confirmed by " + JSON.stringify(proof.by)
    : "Gate " + JSON.stringify(proof.gate) + " passed for PR #" + proof.pr + " at " + proof.mergedSha;
  const scope = [cwd, pin, deps.own, deps.holder, deps.installations, operation, proof];
  const fingerprint = Bun.CryptoHasher.hash("sha256", JSON.stringify(scope), "hex");
  const question = [
    "Record the completed deployment of " + spec + " phase " + phase + " on " + day + "?",
    evidence + ". Checkout " + JSON.stringify(cwd) + " at " + pin.head + ".",
    "Update the shared board marker and session stamp. This can unblock dependent phases. No deployment will run.",
    "Board " + recordHead + " · Proposal " + fingerprint,
    'Reply exactly "' + answer + '" to confirm.',
  ].join("\n\n");
  return { question, text: JSON.stringify({ args, fingerprint }) };
}

export async function runPhaseDeployedCommand(argv: readonly string[], readReceipt?: ConfirmDeployment,
  bind: (stage: Stage) => Promise<DeploymentBinding | undefined> = nativeBinding): Promise<Result<Outcome>> {
  try {
    const reply = isDeepStrictEqual(argv, ["reply", "phase-deployed"]);
    if (!reply && !parse(argv)) return held;
    if (typeof readReceipt !== "function") return unavailable;
    const command = [...argv];
    const binding = await bind(reply ? "reply" : "question");
    if (!binding || !binding.current()) return held;
    const { cwd, pin, deps, saved } = binding;
    const row = parseJson(saved ?? "");
    const args = reply ? isRecord(row) && Array.isArray(row.args) && row.args : command;
    const request = args && parse(args);
    if (!args || !request || !binding.matchesRequest(args.join(" "))) return held;
    const { spec, phase, day } = request;
    const prepared = await target(binding, spec, phase);
    if (!prepared.ok) return held;
    const base = prepared.value;
    // Preview stops before the pre-push publication check, so run the read-only completion check first.
    if (!reply) {
      const verified = await managedBoard(cwd, { ...base, action: "verify-phase" }, deps);
      if (!verified.ok || verified.value.kind !== "unchanged") return held;
    }
    const operation = { ...base, action: "deployed", day } as const;
    let draft: ReturnType<typeof proposal> | undefined;
    const confirmDeployment: ConfirmDeployment = scope => {
      if (!binding.current() || scope.head !== pin.head) return held;
      const receipt = readReceipt(scope);
      if (!receipt.ok) return unavailable;
      const proposed = proposal(binding, args, operation, receipt.value);
      if (reply && (saved !== proposed.text || !binding.matchesQuestion(proposed.question) || !binding.matchesAnswer(answer))) return held;
      draft = proposed;
      return receipt;
    };
    let planned = false;
    let consumed = false;
    const seams: GitSeams = { recordPorts(git) {
      const ports = recordPortsOf(git, deps);
      if (!ports) return;
      const { port } = ports;
      return { read: ports.read, port: {
        ...port,
        commit(tip, changes, message) {
          if (!draft || tip.kind !== "at" || tip.sha !== base.recordHead || !binding.current()) return held;
          if (!reply) {
            planned = true;
            return previewStop;
          }
          if (consumed || !binding.consume()) return held;
          consumed = true;
          return port.commit(tip, changes, message);
        },
        push(commit, lease) {
          return consumed && binding.current() ? port.push(commit, lease) : { kind: "failed", reason: held.reason };
        },
      } };
    } };
    const result = await managedBoard(cwd, operation, { ...deps, confirmDeployment, seams });
    if (reply) {
      if (consumed && result.ok && result.value.kind === "landed") return { ok: true, value: result.value };
      return consumed ? { ok: false, reason: "Check the marker on origin before retrying. The write is unconfirmed." } : held;
    }
    if (!planned || !draft || result.ok || result.reason !== previewStop.reason || !(await binding.refresh()) || !binding.current()
      || !createExclusive(binding.file, draft.text, crypto.randomUUID())) return held;
    return { ok: true, value: { kind: "question", finalAnswer: draft.question } };
  } catch { return held; }
}

if (import.meta.main) {
  const result = await runPhaseDeployedCommand(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
