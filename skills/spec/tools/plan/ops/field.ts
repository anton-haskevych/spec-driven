import { hasFinishedStatus } from "../../graph/nodes";
import type { ChangeKindName } from "../../record/change-kinds";
import { LIVE_LAYOUT, supportsSpecLayout } from "../../record/layout";
import { isPlainObject } from "../../record/document";
import type { RecordPlan } from "../../record/write";
import { readSpecDoc, type SpecDoc } from "../docs/spec-doc";
import { specDocPath } from "../kinds";

export const SPEC_FIELD_KEYS = ["status", "owner", "focus", "ship"] as const;
export type SpecFieldKey = (typeof SPEC_FIELD_KEYS)[number];

// `null` clears the field. Focus keeps its command's rules: add only out of focus, move and drop only in it.
export interface FieldIntent {
  spec: string;
  key: SpecFieldKey;
  value: string | null;
  expected?: string | null;
  focus?: "add" | "move" | "drop";
}

export const EXPLICIT_STATUS = "explicit-status" satisfies ChangeKindName;
export const FIELD_COMMAND = "field" satisfies ChangeKindName;

export function setsOpenStatus(intent: FieldIntent): boolean {
  return intent.key === "status" && (intent.value === null || !hasFinishedStatus({ status: intent.value }));
}

export function staleField(spec: string, key: SpecFieldKey) {
  return `${spec} ${key} changed since it was read; read it again`;
}

export function missingFocus(spec: string) {
  return `${spec} is not in focus`;
}

export function fieldPlan(intent: FieldIntent, source = EXPLICIT_STATUS): RecordPlan {
  return (view) => {
    const spec = readSpecDoc(view.doc(specDocPath(intent.spec))).doc;
    if (!spec || spec.name !== intent.spec || !supportsSpecLayout(spec.layout)) return { refused: `${intent.spec} is not on the board` };
    const current = spec[intent.key];
    const refusal = intent.focus ? focusRefusal(intent, spec) : undefined;
    if (refusal) return { refused: refusal };
    if ((current ?? null) === intent.value) return { unchanged: true };
    if (source === FIELD_COMMAND && spec.layout >= LIVE_LAYOUT && intent.key === "status" && intent.value === "done")
      return { refused: "this older completion cannot confirm the current release", final: true };
    if (intent.expected !== undefined && (current ?? null) !== intent.expected) return { refused: staleField(intent.spec, intent.key) };
    const patch = { [intent.key]: intent.value, ...(intent.key === "status" && spec.followUps && { followUps: null }) };
    return { ops: [{ op: "update", path: specDocPath(intent.spec), patch }], message: `record: ${intent.key} ${intent.spec} ${intent.value ?? "none"}` };
  };
}

function focusRefusal({ spec, focus, value }: FieldIntent, doc: SpecDoc): string | undefined {
  if (focus === "add" && doc.focus) return `${spec} is already in focus (${doc.focus}); use move`;
  if ((focus === "move" || focus === "drop") && !doc.focus) return missingFocus(spec);
  if (focus === "move" && doc.focus === value) return `${spec} is already ${value}`;
  return undefined;
}

export function readFieldIntent(args: unknown): FieldIntent | undefined {
  if (!isPlainObject(args)) return undefined;
  const { spec, key, value, focus, expected } = args;
  if (expected !== undefined && expected !== null && typeof expected !== "string") return undefined;
  if (typeof spec !== "string" || !SPEC_FIELD_KEYS.includes(key as SpecFieldKey)) return undefined;
  if (value !== null && typeof value !== "string") return undefined;
  if (focus !== undefined && focus !== "add" && focus !== "move" && focus !== "drop") return undefined;
  if (key === "focus" ? !focus || (focus === "drop") !== (value === null) : focus !== undefined) return undefined;
  return { spec, key: key as SpecFieldKey, value, ...(focus ? { focus } : {}), ...(expected === undefined ? {} : { expected }) };
}
