import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { hasMatchKey } from "../../core/people";
import { focusBand, shipMode } from "../../core/spec-meta";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { readFieldIntent } from "../../plan/ops/field";
import type { PairedField } from "./paired-fields";

export type FieldRequest = { action: "field"; intent: PairedField["intent"] } | { action: "sync" };

export function validFieldRequest(input: unknown, mode?: "preview"): input is FieldRequest {
  if (!isRecord(input)) return false;
  const { action } = input;
  if (action === "sync") return isDeepStrictEqual(input, { action });
  if (action !== "field") return false;
  const intent = readFieldIntent(input.intent);
  if (!intent || intent.expected !== undefined || !SPEC_NAME.test(intent.spec) || !isDeepStrictEqual(input, { action, intent })) return false;
  const { key, value } = intent;
  if (value !== null && (!value || value.trim() !== value || value.startsWith("--")
    || !value.isWellFormed() || !terminalWord(value) || Buffer.byteLength(value) > 512)) return false;
  if (key === "owner" && value?.toLowerCase() === "me") return mode === "preview";
  if (key === "owner") return value === null || (hasMatchKey(value) && value.toLowerCase() !== "none");
  if (key === "ship") return !!value && shipMode(value) === value;
  if (key === "focus") return value === null || focusBand(value) === value;
  return !!value;
}

export function fieldText(request: FieldRequest) {
  if (request.action === "sync") return "record sync";
  const { spec, key, value, focus } = request.intent;
  if (key === "focus") return "focus " + focus + " " + spec + (value ? " " + value : "");
  return (key === "status" ? "spec-status" : key) + " " + spec + " " + (value ?? "none");
}

export function fieldAnswer(command: string) {
  return command === "record sync" ? "Yes, sync this field" : "Yes, change this field";
}

export function keepPublishedCommand(spec: string, key: string) {
  return "record keep-published " + spec + (key === "owner" ? " owner" : "");
}
