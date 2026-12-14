import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Env } from "../core/env";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { planClaudeLaunch } from "../runtime/claude/interactive";
import { inspectCandidate } from "../runtime/codex/candidate";
import { planCodexLaunch } from "../runtime/codex/launch";
import { sameSource } from "../runtime/identity";
import type { SourceRef } from "../runtime/sessions";
import type { WriterInstallation } from "../runtime/writer-contract";
import { verifyManagedReuse } from "../trees/managed-effects";
import type { ManagedTarget } from "../trees/managed-state";
import type { VerifyLease } from "../workspaces/coordination";
import type { InteractiveRequest, InteractiveTarget, LaunchEvidence } from "./interactive";
import { withManagedLaunch, type DeliveryWorkspace } from "./managed";
import { reserveInteractiveLaunch } from "./managed-terminal-state";
import { pickTerminal } from "./terminal";

type Plan = Extract<ReturnType<typeof planClaudeLaunch | typeof planCodexLaunch>, { ok: true }>["value"];
type Attempt = { id: string; target: InteractiveTarget };
type Acknowledgement = Attempt & { kind: "acknowledged" };
type Unknown = Attempt & { ok: false; kind: "outcome-unknown"; reason: string };

export interface ManagedTerminal {
  source: SourceRef;
  env: Env;
  open(request: { id: string; plan: Plan }, verify: VerifyLease): Promise<Result<Acknowledgement>>;
}

interface Dependencies {
  workspace: DeliveryWorkspace;
  installation: WriterInstallation;
  terminal: ManagedTerminal;
}

export function inspectLaunchInstallation(installed: WriterInstallation): Result<LaunchEvidence["installation"]> {
  const { source, candidate } = installed;
  const actual = inspectCandidate(candidate.root);
  if (!actual.ok) return actual;
  if (!isDeepStrictEqual(actual.value, candidate)) return { ok: false, reason: "launch installation changed" };
  const skill = join(actual.value.root, "skills/spec/SKILL.md");
  return { ok: true, value: { ...actual.value, source: { ...source }, skill } };
}

const pendingReservation = { ok: false, reason: "preserve the unmatched launch reservation" } as const;

function unknown(attempt: Attempt): Unknown {
  return { ...attempt, ok: false, kind: "outcome-unknown", reason: "check the pending interactive launch before retrying" };
}

export function terminalLaunchPlan(input: InteractiveRequest, evidence: LaunchEvidence, env: Env): Result<Plan> {
  return input.source.runtime === "claude" ? planClaudeLaunch(input, evidence, env) : planCodexLaunch(input, evidence);
}

export async function launchManagedTerminal(
  projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: Dependencies,
): Promise<Result<Acknowledgement> | Unknown> {
  const { workspace, terminal } = deps;
  const installation = structuredClone(deps.installation);
  const { source } = installation;
  const env = { ...terminal.env };
  if (!sameSource(request.source, source) || !sameSource(source, terminal.source)
    || (source.runtime === "claude" ? !pickTerminal(env) : source.runtime !== "codex"))
    return { ok: false, reason: "selected launch host or terminal unavailable" };
  let sent: Attempt | undefined;
  const outcome = await withManagedLaunch<Acknowledgement>(projectDir, request, assignment, {
    workspace, verifyManagedReuse,
    inspectInstallation: () => inspectLaunchInstallation(installation),
    async consume(input, evidence, verifyLease) {
      const plan = terminalLaunchPlan(input, evidence, env);
      if (!plan.ok) return plan;
      const state = stateDir(gitAt(projectDir, workspace.runner));
      if (!state.ok) return state;
      const target = plan.value.target;
      const verify: VerifyLease = () => sameSource(terminal.source, source) && isDeepStrictEqual(deps.installation, installation)
        ? verifyLease() : { ok: false, reason: "launch binding changed" };
      const reservation = reserveInteractiveLaunch(state.value, target, verify);
      if (!reservation.ok) return reservation;
      const { current, id } = reservation.value;
      const held = current();
      if (!held.ok) return held;
      sent = { id, target };
      if (workspace.bindReservation && !workspace.bindReservation(sent)) return pendingReservation;
      const reply = await terminal.open({ id, plan: structuredClone(plan.value) }, current);
      const expected: Acknowledgement = { kind: "acknowledged", id, target };
      if (!reply.ok || !isDeepStrictEqual(reply.value, expected) || !current().ok)
        return { ok: false, reason: "unverified terminal acknowledgement" };
      return { ok: true, value: expected };
    },
  });
  return !outcome.ok && sent ? unknown(sent) : outcome;
}
