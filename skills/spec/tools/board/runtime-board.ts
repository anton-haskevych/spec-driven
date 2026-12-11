import type { SessionRef } from "../runtime/sessions";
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
  const view: ObservedBoard = { ...inputs, attribution, own, health: observationHealth(inputs) };
  const board = buildBoard(view, now, me);
  return who ? { ...board, people: [personWork(view, board, who)] } : board;
}
