export type OperationOutcome<Evidence = unknown> =
  | { kind: "never"; reason: string }
  | { kind: "outstanding"; reason: string }
  | ({ kind: "confirmed" } & Evidence)
  | { kind: "conflict" }
  | { kind: "denied"; reason: string }
  | { kind: "unknown"; reason: string };
