import type { SessionRef } from "../runtime/sessions";
import { withCloud } from "./cloud-rows";
import { buildBoard } from "./lanes";
import type { RuntimeBoardInputs } from "./load";
import type { Board } from "./model";
import { personWork } from "./person-work";
import { attributeRuntimeSessions } from "./runtime-attribution";
import { observationHealth, type ObservedBoard } from "./observed";

export function buildRuntimeBoard(inputs: RuntimeBoardInputs, now: Date, me?: string, own?: SessionRef, who?: string): Board {
  const candidates = new Set(inputs.nodes.keys());
  for (const tree of inputs.workspaces) for (const name of tree.branchOnly.keys()) candidates.add(name);
  const attribution = attributeRuntimeSessions(inputs, candidates);
  const view: ObservedBoard = { ...inputs, attribution, own, health: observationHealth(inputs, attribution, now) };
  const built = buildBoard(view, now, me);
  const board: Board = { ...built, lanes: { ...built.lanes, inFlight: built.lanes.inFlight.map((row) => withCloud(row, inputs)) } };
  return who ? { ...board, people: [personWork(view, board, who)] } : board;
}
