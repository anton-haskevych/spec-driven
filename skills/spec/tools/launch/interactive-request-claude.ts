import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import type { Env } from "../core/env";
import { stateDirIn } from "../core/git";
import { systemAsyncRunner, type AsyncRunner, type Runner } from "../core/run";
import { readClaudeInstallation } from "../runtime/claude/installation";
import { digest, firstClaudeRequest, inviteFile } from "../runtime/claude/interactive-witness";
import { inCheckout, prepareClaude } from "../runtime/claude/launch";
import { readProofFile } from "../runtime/codex/launch-witness";
import { currentCheckout } from "../runtime/codex/terminal-proof";
import { sameSession, sameSource, sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import type { InteractiveTarget } from "./interactive";
import { answer, proposal } from "./interactive-request-approval";
import type { interactiveHost } from "./interactive-request-host";
import { inspectLaunchInstallation } from "./managed-terminal";
import { pendingInteractiveLaunches, type InteractiveRoot, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { terminalPlan } from "./terminal";
import { reconcileInteractiveLaunch } from "./terminal-reconcile";
import { launchTitle } from "./title";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
const unknown = { ok: false, reason: "Cannot verify the original Claude launch." } as const;

export function invitedTerminal(attempt: PendingInteractiveLaunch, env: Env) {
  const { target, id } = attempt;
  if ((target.mode !== "execute" && !(target.mode === "babysit" && target.hold))
    || attempt.observed || !sameSource(target.installation.source, CLAUDE_CODE_SOURCE)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return;
  const prepared = prepareClaude({ subCommand: target.mode, spec: target.spec, target: target.phase, hold: target.mode === "babysit" }, env);
  if (!prepared.ok || !prepared.value.command.startsWith("claude ")) return;
  const original = terminalPlan(inCheckout(target.cwd, prepared.value), env);
  if (!original.ok || original.value.terminal === "orca") return;
  const command = "claude --session-id " + id + prepared.value.command.slice("claude".length);
  const bound = terminalPlan(inCheckout(target.cwd, { ...prepared.value, command }), env);
  if (bound.ok) return { approved: original.value.argv, argv: bound.value.argv };
}

function invitation(host: Host, attempt: PendingInteractiveLaunch, env: Env) {
  const plan = invitedTerminal(attempt, env);
  const { capture, snapshot } = host;
  const bound = "selection" in snapshot && attempt.target.mode === "execute" && isDeepStrictEqual(snapshot.selection, attempt);
  if (!plan || !capture.peerBinding || (!bound && (!capture.matchesQuestion(proposal(snapshot, attempt.target, plan.approved))
    || !capture.matchesAnswer(answer)))) return;
  const path = inviteFile(snapshot.common, attempt.id);
  const text = digest([snapshot, capture.peerBinding, attempt, plan]);
  return { ...plan, path, text };
}

export function inviteClaude(host: Host, target: InteractiveTarget, env: Env, terminal: Runner): Runner {
  return { run(argv, options) {
    const refused = { code: 1, stdout: "", stderr: unknown.reason };
    const saved = pendingInteractiveLaunches(stateDirIn(host.snapshot.common));
    if (!saved.ok || options?.cwd !== target.cwd) return refused;
    const attempt = saved.value.find(row => isDeepStrictEqual(row.target, target));
    if (!attempt) return refused;
    const invite = invitation(host, attempt, env);
    if (!invite || !isDeepStrictEqual(argv, invite.approved) || readProofFile(invite.path + ".witness")
      || !createExclusive(invite.path, invite.text, crypto.randomUUID())) return refused;
    return terminal.run(invite.argv, options);
  } };
}

export async function reconcileClaude(host: Host, attempt: PendingInteractiveLaunch, catalog: AsyncRunner = systemAsyncRunner,
  onObserved?: (root: InteractiveRoot, witness: string) => void) {
  const invite = invitation(host, attempt, process.env);
  if (!invite || readProofFile(invite.path) !== invite.text) return;
  const { id, target } = attempt;
  const ref = legacyClaudeRef(id);
  const key = sessionKey(ref);
  const processPin = host.claudeProcess(key);
  const witness = readProofFile(invite.path + ".witness");
  const installed = host.pair.find(row => sameSource(row.source, ref.source));
  if (!processPin || !witness || !installed) return;
  const signal = AbortSignal.timeout(15_000);
  const { cwd } = host.snapshot;
  const workspace = host.workspace({ path: target.cwd, branch: target.branch });
  const current = () => !signal.aborted && readProofFile(invite.path) === invite.text
    && readProofFile(invite.path + ".witness") === witness;
  const live = async () => {
    const first = await firstClaudeRequest(attempt, signal);
    if (!first || digest([invite.text, first, processPin]) !== witness || !current()) return;
    const selected = await readClaudeInstallation(target.cwd, catalog, signal);
    const { root, revision, version } = target.installation;
    if (selected.ok && selected.value.root === root && selected.value.version === version
      && selected.value.revision === revision && await host.valid() && current()) return first;
  };
  const result = await reconcileInteractiveLaunch(cwd, attempt, {
    terminal: { source: ref.source, async read(reserved) {
      const first = reserved === id && await live();
      if (!first) return unknown;
      return { ok: true, value: [{ id, target, kind: "fresh-root", state: "live", root: { ref, firstTurn: first.firstTurn } }] };
    } },
    workspace: {
      ...workspace,
      verifyWriter(verify) {
        if (!current() || !workspace.verifyWriter(verify).ok) return unknown;
        const checked = inspectLaunchInstallation(installed);
        return checked.ok && isDeepStrictEqual(checked.value, target.installation)
          && currentCheckout(cwd, target, workspace.runner) && current() ? verify() : unknown;
      },
      async refreshSessions() {
        if (!await live()) return unknown;
        const refreshed = await workspace.refreshSessions();
        if (!refreshed.ok) return refreshed;
        const { snapshot, startDirs } = refreshed.value;
        const session = snapshot.sessions.find(row => sameSession(row.ref, ref));
        if (session?.cwd !== target.cwd || session.status !== "busy" || session.attention
          || session.name !== launchTitle(target.spec, target.mode, target.phase)) return unknown;
        const latest = await firstClaudeRequest(attempt, signal);
        if (!latest || digest([invite.text, latest, processPin]) !== witness || !current()) return unknown;
        if (startDirs.has(key)) return startDirs.get(key) === target.cwd ? refreshed : unknown;
        if (process.platform !== "darwin") return unknown;
        const known = new Map(startDirs);
        known.set(key, target.cwd);
        return { ok: true, value: { snapshot, startDirs: known } };
      },
    },
  });
  if (result.ok && result.value.kind === "observed" && current()) {
    onObserved?.(result.value.root, witness);
    return target;
  }
}
