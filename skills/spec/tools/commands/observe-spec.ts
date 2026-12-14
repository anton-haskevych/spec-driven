import { loadRuntimeBoardClaimInputs, type RuntimeBoardClaim } from "../board/runtime-claim-inputs";
import { remoteHolderName } from "../claims/remote-payload";
import { inFlightBlock } from "../context/in-flight";
import { exactPhase } from "../context/select-phase";
import { renderStatusTable } from "../context/status-table";
import { notesForPhase } from "../core/in-flight";
import type { Result } from "../core/result";
import { resolveSpec } from "../core/spec-folders";
import type { PhaseState, SpecState } from "../core/spec-state";
import { loadNodes } from "../graph/nodes";
import type { PlanSource } from "../plan/read-plans";
import { playbooksForSpec } from "../playbook/playbooks";
import { renderPlaybooks } from "../playbook/render";
import { readySet } from "../ready/ready-set";
import { renderReadySet } from "../ready/render";
import { registeredSources } from "../sessions/list";
import { sessionLabel } from "../sessions/label";
import { withBoardLines } from "./context";
import { neighborhoodReport } from "./graph";
import { localResolutionLines } from "./resolve-docs";
import type { ObservationDeps } from "./observe";

export interface NamedObservation {
  kind: "status" | "context";
  name: string;
  phase?: string;
  local: boolean;
}

export async function observeSpec(
  dir: string, request: NamedObservation, plans: PlanSource, warnings: readonly string[], deps: ObservationDeps,
): Promise<Result<string>> {
  const spec = resolveSpec(dir, request.name);
  if (typeof spec === "string") return { ok: false, reason: spec };
  const state = plans.state(spec);
  const phase = request.phase ? exactPhase(state.phases, request.phase) : undefined;
  if (request.phase && !phase) return { ok: false, reason: "requested phase missing or ambiguous" };
  const lines = [renderStatusTable(state)];
  if (request.kind === "status" && request.local && phase)
    lines.push(...localResolutionLines(dir, spec, phase.id, deps.runner));
  if (!plans.isJoined(spec.name)) lines.push(...warnings);
  if (request.kind === "context") {
    const held = await loadRuntimeBoardClaimInputs(dir, {
      runner: deps.runner, readers: request.local ? [] : deps.readers, legacySource: deps.legacySource,
      localSources: request.local ? [] : [...registeredSources(plans.record, deps.now), ...(deps.localSources ?? [])],
      remote: request.local ? undefined : deps.remote, now: () => deps.now.toISOString(),
      readBaseStates: async () => ({ ok: true, value: new Map([[spec.name, state]]) }),
    });
    if (!held.ok) return held;
    const { snapshot, claims } = held.value;
    if (request.local || !deps.remote) lines.push("Origin claims not checked.");
    for (const entry of snapshot.coverage) {
      if (entry.state === "unavailable") lines.push(`${entry.source.runtime} sessions unavailable: ${entry.source.key} (${entry.reason})`);
    }
    lines.push(...claims.filter(({ claim }) => claim.spec === spec.name).map(claimLine));
    lines.push(...orientation(dir, state, plans, phase));
  }
  const body = withBoardLines(plans, spec, lines.join("\n\n"), { observer: deps.own, now: () => deps.now }, { dir, runner: deps.runner });
  return { ok: true, value: `<spec-pack spec="${spec.name}" mode="${request.kind}">\n${body}\n</spec-pack>` };
}

function claimLine(held: RuntimeBoardClaim): string {
  const { claim } = held;
  const name = held.status === "remote" ? remoteHolderName(held) : sessionLabel(claim.sessionName, claim.ref.id);
  return `Claim: ${claim.spec}#${claim.phase} · ${held.status} · ${name} (${claim.ref.source.runtime})`;
}

function orientation(dir: string, state: SpecState, plans: PlanSource, phase?: PhaseState): string[] {
  const nodes = loadNodes(dir, plans);
  const notes = state.inFlight ?? [];
  const playbooks = playbooksForSpec(dir, state.spec, phase?.playbook);
  return [
    "Dependencies only. No work is reserved or authorized.",
    renderReadySet(readySet(state, nodes)),
    ...(phase ? [`### Phase ${phase.id} — ${phase.name}\n${phase.entry ?? "(missing phase file)"}`] : []),
    inFlightBlock(state.spec.dir, phase ? notesForPhase(notes, phase.id, phase.edges.pr) : notes),
    ...(playbooks.length ? [renderPlaybooks(playbooks)] : []),
    neighborhoodReport(nodes, state.spec.name, dir),
  ];
}
