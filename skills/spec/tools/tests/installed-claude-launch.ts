import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { parseInteractiveRequest, confirmedRequest } from "../launch/interactive-request";
import { answer, proposal } from "../launch/interactive-request-approval";
import { invitedTerminal } from "../launch/interactive-request-claude";
import { interactiveHost } from "../launch/interactive-request-host";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { readClaudeInstallation } from "../runtime/claude/installation";
import { digest } from "../runtime/claude/interactive-witness";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { readProofFile } from "../runtime/codex/launch-witness";
import { sameSession, sessionKey } from "../runtime/identity";
import { legacyClaudeRef } from "../sessions/own";
import { withWorkspaceLease } from "../workspaces/coordination";
import { launchScope, sdkReceipt, trialProject, type LaunchScope } from "./installed-claude-launch-scope";
import { uuid } from "./installed-claude-file-stream";
import { noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";
import { physicalPlacement, type TerminalAdapter } from "./installed-claude-terminal";

export type DisposableAdapter = (request: Readonly<LaunchScope["adapter"]>) => "sent" | "unknown";
const blocked = { ok: false, status: "blocked", reason: "Verify the marked disposable terminal trial and the exact active request." } as const;
const pending = { ok: false, status: "pending", reason: "Keep the original reservation. Verify this receiver without relaunching." } as const;

function callerMatches(caller: unknown, scope: LaunchScope, processPin: { pid: number; procStart: string }): caller is ClaudeEntryReceipt {
  if (!isRecord(caller) || !uuid(caller.selectionId) || caller.scope !== "user") return false;
  const { cwd, pluginRoot: root, version, revision, sessionId } = scope.adapter;
  const dir = gitAt(cwd, systemRunner).out(["rev-parse", "--absolute-git-dir"]);
  return dir.ok && isDeepStrictEqual(caller, { kind: "claude-entry", cwd, gitDir: dir.value, common: scope.common,
    ref: legacyClaudeRef(sessionId), selectionId: caller.selectionId, scope: caller.scope, ...processPin,
    assetsAtEntry: { root, version, revision } });
}

async function reconcile(setup: string[], text: string, catalogs: RestartCatalogs, placement?: ReturnType<typeof physicalPlacement>) {
  const scope = launchScope(setup);
  if (!scope) return pending;
  const host = await interactiveHost({ inspect: { receipt: scope.attempt } }, text, catalogs);
  if (!host.ok || !host.capture.peerBinding || !host.capture.matchesAnswer(answer)) return pending;
  const { attempt, adapter, invitation, receipt } = scope;
  const plan = invitedTerminal(attempt, process.env);
  if (!plan || !host.capture.matchesQuestion(proposal(host.snapshot, attempt.target, plan.approved))
    || digest([host.snapshot, host.capture.peerBinding, attempt, plan]) !== invitation) return pending;
  const ref = legacyClaudeRef(attempt.id);
  const pin = host.claudeProcess(sessionKey(ref));
  const saved = readProofFile(receipt);
  const data = saved && parseJson(saved);
  if (!saved || !pin || !isRecord(data) || !callerMatches(data.caller, scope, pin)) return pending;
  const caller = data.caller;
  const workspace = host.workspace({ path: adapter.cwd, branch: attempt.target.branch });
  const checked = await withWorkspaceLease(host.snapshot.cwd, systemRunner, async verify => {
    const valid = () => workspace.verifyWriter(verify).ok && readProofFile(receipt) === saved
      && (placement ? placement.matches(scope, pin) : !lstatSync(receipt + ".placement", { throwIfNoEntry: false }))
      && isDeepStrictEqual(launchScope(setup), scope) && sdkReceipt(scope, caller) === saved;
    if (!valid()) return pending;
    const fresh = await workspace.refreshSessions();
    if (!fresh.ok || fresh.value.snapshot.coverage.some(row => row.state !== "complete")) return pending;
    const rows = fresh.value.snapshot.sessions.filter(row => sameSession(row.ref, ref) || row.cwd === adapter.cwd);
    const [peer] = rows;
    if (!peer || rows.length !== 1 || !sameSession(peer.ref, ref) || peer.cwd !== adapter.cwd || peer.status !== "busy"
      || peer.name !== adapter.title || peer.attention || peer.parent || peer.continuation) return pending;
    const installed = await readClaudeInstallation(adapter.cwd, catalogs.claude, AbortSignal.timeout(5000));
    if (!installed.ok || installed.value.root !== adapter.pluginRoot || installed.value.version !== adapter.version
      || installed.value.revision !== adapter.revision || !await host.valid() || !valid()
      || !createExclusive(receipt + ".checked", digest(saved), crypto.randomUUID())) return pending;
    return { ok: true, value: true };
  });
  return checked.ok ? { ok: true, value: { kind: placement ? "terminal-sdk-receipt" : "receipt-only",
    execution: false, claimed: false, cwd: adapter.cwd } } as const : pending;
}

export async function withClaudeLaunch(setup: string[], argv: string[], adapter: DisposableAdapter | TerminalAdapter) {
  const sync = systemRunner.run;
  const asyncRun = systemAsyncRunner.run;
  let sent = false;
  try {
    const request = parseInteractiveRequest(argv);
    const root = setup[4];
    const env = process.env;
    if (!root || !request || request.host !== "claude" || request.spec !== "alpha" || request.phase !== "1"
      || !env.CODEX_THREAD_ID || env.ORCA_CLI_COMMAND || env.SPEC_LAUNCH_MODEL || env.SPEC_LAUNCH_EFFORT) return blocked;
    const sandbox = trialProject(root);
    const placement = typeof adapter === "function" ? undefined : physicalPlacement(setup, adapter);
    if (typeof adapter === "function" ? env.TMUX !== join(root, "evidence/disposable-adapter")
      || lstatSync(env.TMUX, { throwIfNoEntry: false }) : !placement || (request.stage !== "question" && !placement.issued())) return blocked;
    if (sandbox.cwd !== sandbox.pilot || (request.stage !== "reconcile"
      && lstatSync(join(root, "claude-init.json"), { throwIfNoEntry: false }))) return blocked;
    const bound = await proofCatalogs(setup, "launch");
    if (!bound) return blocked;
    try {
      if (bound.key !== sandbox.key) return blocked;
      noPullRequests();
      const local = systemRunner.run;
      systemRunner.run = (args, options) => {
        if (args[0] === "git" && args.includes("push")) throw new ProofRefusal("Receipt only.");
        return local(args, options);
      };
      if (request.stage === "reconcile") return await reconcile(setup, request.text, bound.catalogs, placement);
      const runner: Runner = { run(args, options) {
        const refused = { code: 1, stdout: "", stderr: "Receiver delivery unknown." };
        const scope = launchScope(setup);
        const plan = scope && invitedTerminal(scope.attempt, env);
        if (sent || request.stage !== "reply" || !scope || !plan || scope.key !== sandbox.key || scope.refs !== sandbox.refs
          || scope.adapter.cwd !== options?.cwd || !isDeepStrictEqual(args, plan.argv)
          || [scope.receipt, scope.receipt + ".checked", scope.adapter.init].some(path => lstatSync(path, { throwIfNoEntry: false }))
          || !createExclusive(scope.receipt + ".invited", digest(scope), crypto.randomUUID())) return refused;
        sent = true;
        const delivered = typeof adapter === "function" ? adapter(Object.freeze(scope.adapter)) : placement?.send(scope);
        return delivered === "sent" ? { code: 0, stdout: "", stderr: "" } : refused;
      } };
      const result = await confirmedRequest(argv, bound.catalogs, runner);
      if (placement && result.ok && result.value.kind === "question" && !placement.pin()) return blocked;
      return result;
    } finally { bound.close(); }
  } catch { return sent ? pending : blocked; }
  finally {
    systemRunner.run = sync;
    systemAsyncRunner.run = asyncRun;
  }
}
