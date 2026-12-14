import { isDeepStrictEqual } from "node:util";
import { managedBoard, type ManagedBoardRequest, type ManagedBoardResult } from "../../commands/managed-board";
import type { Result } from "../../core/result";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { readFieldIntent } from "../../plan/ops/field";
import type { ActiveFieldSelection } from "../claude/active-field";
import { approvedFieldTip } from "./field-request-guard";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { bindBoardWriter, systemBoardWriter } from "./paired-board-writer";

export type PairedField = Required<Extract<ManagedBoardRequest, { action: "field" }>>;
export type FieldScope = Omit<BoardScope, "operation" | "recovery"> & { operation: PairedField };
const denied = { ok: false, reason: "confirm the exact board field, previous value and requested change" } as const;

export async function runPairedField(input: InstalledSelection | ActiveFieldSelection, request: PairedField,
  authorize: (scope: FieldScope) => Promise<Result<true>>,
  deps: PairedBoardDeps & { fieldTip?: string } = systemBoardWriter): Promise<ManagedBoardResult> {
  try {
    const operation = structuredClone(request);
    const { fieldTip } = deps;
    const { action, generation, prior } = operation;
    const intent = readFieldIntent(operation.intent);
    if (typeof authorize !== "function" || action !== "field" || typeof generation !== "string" || !generation
      || !intent || intent.expected !== undefined || !SPEC_NAME.test(intent.spec)
      || ![prior, intent.value].every(value => value === null || (typeof value === "string" && terminalWord(value) && value.trim() === value))
      || !isDeepStrictEqual(operation, { action, generation, prior, intent })) return denied;
    const writer = "kind" in input ? fieldTip && (await import("../claude/active-field")).selectedActiveField(input, operation)
      : await bindBoardWriter(input, ["spec", "spec-update"], deps);
    if (!writer) return denied;
    if (!writer.ok) return writer;
    const intended = { ...writer.scope, operation };
    const scope = structuredClone(intended);
    const approved = await authorize(scope);
    if (approved?.ok !== true || approved.value !== true || !isDeepStrictEqual(scope, intended)) return denied;
    const bound = fieldTip === undefined ? writer.bound
      : { ...writer.bound, seams: approvedFieldTip(writer.scope.common, fieldTip) };
    return await managedBoard(writer.scope.cwd, operation, bound);
  } catch {
    return { ok: false, reason: "cannot verify the installed field writer and authorization" };
  }
}
