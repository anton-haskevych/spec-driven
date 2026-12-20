import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import type { Result } from "../../core/result";
import { sameSession } from "../identity";
import { verifyPilotWorkspace } from "../pilot-workspace";
import { pilotCommandRefusal, pilotContextArgs, type PlanningPilot } from "../workflow-capabilities";
import { codexIdentity, verifyCodexSession, type CodexEntryDeps } from "./entry";
import { withPickup } from "./pickup";
import { pendingPickup, pickupFile, serializePilotWrite } from "./pickup-state";
import { retainDecisions } from "./planning-presentation";
import { checkPlanningCommit } from "./planning-commit";
import { matchesPlanningStep, verifyPlanningTurns, type PlanningEvidence, type PlanningScope, type PlanningStep } from "./planning-evidence";
import type { ProbeRpc } from "./probe-rpc";

export interface PlanningTransition {
  step: PlanningStep;
  spec: string;
  cwd: string;
  legacyProjectDir: string;
  revision: string;
  head: string;
}

export interface PlanningDeps extends Pick<CodexEntryDeps, "env" | "assets" | "runner" | "observe" | "now"> {
  readUserDecisions(): Promise<Result<PlanningEvidence>>;
  connectAuthor(endpoint: string): Promise<Result<ProbeRpc>>;
}

const changed = { ok: false, reason: "Planning author, project or approval changed. Preserve the checkout and confirm the current decision." } as const;

function planningScope(request: PlanningTransition, deps: PlanningDeps): Result<PlanningScope> {
  const own = codexIdentity(request.revision, deps);
  if (!own.ok) return own;
  const workspace = verifyPilotWorkspace(request.cwd, request.legacyProjectDir, deps.runner);
  if (!workspace.ok) return workspace;
  const original = realpathSync(request.legacyProjectDir);
  const { revision, spec } = request;
  return { ok: true, value: { cwd: workspace.value, original, author: own.value, revision, spec, root: deps.assets.root } };
}

async function activeAuthor(scope: PlanningScope, deps: PlanningDeps, coverage: "caller" | "all") {
  const result = await verifyCodexSession(scope.cwd, scope.author, deps, undefined, coverage);
  if (!result.ok) return result;
  const sessions = result.value.snapshot.sessions.filter((s) => sameSession(s.ref, scope.author));
  const [author] = sessions;
  if (sessions.length !== 1 || !author || author.parent || author.attention || author.status !== "busy" || !result.value.endpoint) return changed;
  return { ok: true, value: { ...result.value, endpoint: result.value.endpoint } } as const;
}

async function checkDecisions(evidence: PlanningEvidence, endpoint: string, deps: PlanningDeps): Promise<Result<true>> {
  const connection = await deps.connectAuthor(endpoint);
  if (!connection.ok) return connection;
  try {
    const turns = await verifyPlanningTurns(connection.value, evidence);
    if (!turns.ok) return turns;
  } finally { connection.value.close(); }
  const fresh = await deps.readUserDecisions();
  if (!fresh.ok) return fresh;
  if (!isDeepStrictEqual(fresh.value, evidence)) return changed;
  return { ok: true, value: true };
}

async function checkAuthor(request: PlanningTransition, target: PlanningPilot, evidence: PlanningEvidence, deps: PlanningDeps): Promise<Result<string>> {
  const { scope } = evidence;
  const first = await activeAuthor(scope, deps, "caller");
  if (!first.ok) return first;
  const { cwd, author, original, revision, spec } = scope;
  const entry = { cwd, legacyProjectDir: original, revision, request: { mode: target.mode, name: spec } };
  const verify = async () => {
    const verified = await checkDecisions(evidence, first.value.endpoint, deps);
    if (!verified.ok) return verified;
    const latest = await activeAuthor(scope, deps, "all");
    if (!latest.ok || latest.value.endpoint !== first.value.endpoint) return changed;
    const current = planningScope(request, deps);
    if (!current.ok || !isDeepStrictEqual(current.value, scope)) return changed;
    const bound = { request: entry, target, own: author, native: latest.value, argv: ["context", ...pilotContextArgs(target)] };
    return withPickup(bound, deps, async () => checkPlanningCommit(evidence, request.head, deps.runner), async () => changed);
  };
  const checked = await verify();
  return checked.ok ? verify() : checked;
}

export async function verifyPlanningTransition(input: PlanningTransition, deps: PlanningDeps): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    const { step, spec, head } = request;
    const target: PlanningPilot = { kind: "local-pilot", mode: step === "research" ? "prep" : "create", spec };
    if (!fullCommit(head) || pilotCommandRefusal(["context", target.mode, spec], target)) return changed;
    const scope = planningScope(request, deps);
    if (!scope.ok) return scope;
    const file = pickupFile(scope.value.cwd, deps.runner);
    return await serializePilotWrite(file, async () => {
      if (pendingPickup(file)) return changed;
      const read = await deps.readUserDecisions();
      if (!read.ok) return read;
      const evidence = structuredClone(read.value);
      if (!matchesPlanningStep(evidence, scope.value, step)) return changed;
      const result = await checkAuthor(request, target, evidence, deps);
      if (!result.ok) return result;
      if (file !== pickupFile(scope.value.cwd, deps.runner) || pendingPickup(file)) return changed;
      return result.ok && !retainDecisions(evidence) ? changed : result;
    });
  } catch {
    return changed;
  }
}
