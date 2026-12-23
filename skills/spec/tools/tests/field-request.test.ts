import { expect, test } from "bun:test";
import { validFieldRequest } from "../runtime/codex/field-request-target";

const spec = "checkout";

test("malformed fields, mixed commands and unsupported recovery actions are rejected before discovery", () => {
  const owner = { spec, key: "owner", value: "Avery" };
  for (const patch of [{ actor: "peer" }, { expected: null }, { spec: "../repo" }, { value: " me" },
    { value: "none" }, { value: "a\nb" }, { value: "a".repeat(513) }, { key: "ship" }, { key: "focus", focus: "add" },
    { key: "status", value: null }, { key: "unknown" }]) {
    expect(validFieldRequest({ action: "field", intent: { ...owner, ...patch } })).toBeFalse();
  }
  for (const action of ["drop", "sync", "plan", "end", "join"]) {
    expect(validFieldRequest({ action, intent: owner })).toBeFalse();
  }
});

