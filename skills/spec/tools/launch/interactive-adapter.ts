import type { Env } from "../core/env";
import { ranOutOfTime, type Runner } from "../core/run";
import { openCodexTerminal, type CodexInteractiveLauncher } from "../runtime/codex/interactive-terminal";
import { sameSource } from "../runtime/identity";
import type { ClaudeSource } from "../runtime/sessions";
import type { WriterInstallation } from "../runtime/writer-contract";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import type { InteractiveRequest } from "./interactive";
import { currentCheckout } from "./managed";
import { launchManagedTerminal, type ManagedTerminal } from "./managed-terminal";

export type InteractiveHost = { source: ClaudeSource; env: Env; runner: Runner } | CodexInteractiveLauncher;

interface Dependencies {
  workspace: ManagedTreeDeps;
  installation: WriterInstallation;
  host: InteractiveHost;
}

const changed = { ok: false, reason: "interactive launch binding or checkout changed" } as const;

export function launchInteractive(projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: Dependencies) {
  const { host, workspace, installation } = deps;
  if ("launch" in host && host.cancel?.aborted) return Promise.resolve(changed);
  const terminal: ManagedTerminal = {
    source: { ...host.source },
    env: "runner" in host ? { ...host.env } : {},
    async open({ id, plan }, verify) {
      const { target } = plan;
      const current = () => sameSource(host.source, target.installation.source) ? verify() : changed;
      const assigned = () => workspace.verifyWriter(current).ok && currentCheckout(projectDir, target, workspace.runner) && current().ok;
      if (plan.kind === "terminal-plan" && "runner" in host) {
        if (!assigned()) return changed;
        const reply = host.runner.run(plan.terminal.argv, { cwd: target.cwd, timeoutMs: 15_000 });
        if (ranOutOfTime(reply) || reply.code !== 0) return { ok: false, reason: "terminal acknowledgement unavailable" };
      } else if (plan.kind === "thread-plan" && "launch" in host) {
        const sent = await openCodexTerminal(host, id, plan, current, assigned);
        if (!sent.ok) return sent;
      } else return changed;
      if (!current().ok) return changed;
      return { ok: true, value: { kind: "acknowledged", id, target } };
    },
  };
  return launchManagedTerminal(projectDir, request, assignment, { workspace, installation, terminal });
}
