import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerInput } from "../../../../runtime/codex/worker-start-native";

interface Binding extends Omit<WorkerHandle, "turn"> {
  sample: string;
  input: WorkerInput;
}

interface PhaseIntent {
  schema: 2;
  binding: Binding;
  configuration: string;
  proof: string;
}

// A PR send binds the held assignment and frame without implying phase delegation.
export type DispatchIntent = PhaseIntent | { schema: 3; binding: Binding; hold: boolean };

interface LegacyQualification {
  binding: Binding;
  inheritedSettings: true;
  independentReadOnly: true;
  availableReviewers: number;
}

export type DispatchRecord = DispatchIntent | LegacyQualification;

export function dispatchRecord(raw: unknown, binding: Binding): DispatchRecord | undefined {
  if (!isRecord(raw) || typeof binding.sample !== "string" || !binding.sample.trim()) return;
  if (binding.reservation.target.kind === "babysit") {
    const pin = binding.reservation.heldPr;
    const held = { schema: 3, binding, hold: !pin?.auto } as const;
    if (pin?.baseHead && pin.deployGate !== undefined && isDeepStrictEqual(raw, held)) return held;
    return;
  }
  const { configuration, proof, availableReviewers } = raw;
  const hash = (s: unknown): s is string => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
  if (raw.schema === 2 && hash(configuration) && hash(proof)) {
    const record = { schema: 2, binding, configuration, proof } as const;
    if (isDeepStrictEqual(raw, record)) return record;
  }
  // Historical receipts are hashed byte-for-byte. Never issue a new one.
  if (typeof availableReviewers === "number" && Number.isSafeInteger(availableReviewers) && availableReviewers >= 3) {
    const record = { binding, inheritedSettings: true, independentReadOnly: true, availableReviewers } as const;
    if (isDeepStrictEqual(raw, record)) return record;
  }
}
