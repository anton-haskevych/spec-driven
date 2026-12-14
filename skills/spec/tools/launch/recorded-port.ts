import type { Env } from "../core/env";
import { systemAsyncRunner, type AsyncRunner, type Runner } from "../core/run";
import { launchRecordedInteractive } from "../runtime/codex/interactive-receiver";
import { connectPickup } from "../runtime/codex/pickup-native";
import type { ClaudeSource } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { checkPending, previewSelections, type ContinuationDeps, type ContinuationPort } from "./continuation-entry";
import type { LaunchEvidence } from "./interactive";
import { launchInteractive, type InteractiveHost } from "./interactive-adapter";
import type { Host } from "./selected-menu";

export interface RecordedHosts {
  claude: Extract<InteractiveHost, { source: ClaudeSource }>;
  codex: {
    endpoint: string;
    cancel?: AbortSignal;
    native: { env: Env; runner: AsyncRunner; connect: typeof connectPickup };
    heldApproval?: string;
  };
}

export function recordedPort(cwd: string, selected: LaunchEvidence["installation"], hosts: RecordedHosts): ContinuationPort {
  const { source, root, version, revision } = selected;
  const installation = { source, candidate: { root, version, revision } };
  return {
    async preflight(routes, workspaceFor) {
      if (routes.length === 1) return checkPending(cwd, workspaceFor(routes[0]!), routes);
      const preview = await previewSelections(cwd, routes, installation, hosts.claude.env, workspaceFor);
      return preview.ok ? { ok: true, value: true } : preview;
    },
    deliver({ request, assignment }, workspace) {
      const deps = { workspace, installation };
      if (request.source.runtime === "claude")
        return launchInteractive(cwd, request, assignment, { ...deps, host: hosts.claude });
      const { endpoint, cancel, heldApproval, native } = hosts.codex;
      return launchRecordedInteractive(cwd, request, assignment, { ...deps, endpoint, cancel, heldApproval }, native);
    },
  };
}

export function installedPort(host: Host, runner: Runner, env: Env, heldApproval?: string): ContinuationDeps["portFor"] {
  const { cwd, endpoint } = host.snapshot;
  return selected => recordedPort(cwd, selected, {
    claude: { source: CLAUDE_CODE_SOURCE, runner, env },
    codex: { endpoint, heldApproval, native: { env: process.env, runner: systemAsyncRunner, connect: connectPickup } },
  });
}
