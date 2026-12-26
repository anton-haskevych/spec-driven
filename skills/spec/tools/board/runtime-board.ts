import { isRecent } from "../sessions/list";
import { sessionEvidence } from "./session-evidence";
import type { SessionRef } from "../runtime/sessions";
import { withCloud } from "./cloud-rows";
import { buildBoard } from "./lanes";
import type { RuntimeBoardInputs } from "./load";
import type { Board } from "./model";
import { personWork } from "./person-work";
import { attributeRuntimeSessions } from "./runtime-attribution";
import { observationHealth, type ObservedBoard } from "./observed";

export function buildRuntimeBoard(inputs: RuntimeBoardInputs, now: Date, me?: string, own?: SessionRef, who?: string): Board {
  return runtimeDisplay(inputs, now, me, own, who).board;
}

export function runtimeDisplay(inputs: RuntimeBoardInputs, now: Date, me?: string, own?: SessionRef, who?: string) {
  const candidates = new Set(inputs.nodes.keys());
  for (const tree of inputs.workspaces) for (const name of tree.branchOnly.keys()) candidates.add(name);
  const current = { ...inputs, sessionDocs: inputs.sessionDocs.filter(doc => isRecent(doc, now)), claims: [...inputs.claimsByPhase.values()] };
  const attribution = attributeRuntimeSessions(current, candidates);
  const evidence = sessionEvidence(current, attribution);
  const view: ObservedBoard = { ...inputs, attribution, evidence, own, health: observationHealth(inputs, evidence) };
  const built = buildBoard(view, now, me);
  const board: Board = { ...built, lanes: { ...built.lanes, inFlight: built.lanes.inFlight.map((row) => withCloud(row, inputs)) } };
  return { board: who ? { ...board, people: [personWork(view, board, who)] } : board, evidence };
}
