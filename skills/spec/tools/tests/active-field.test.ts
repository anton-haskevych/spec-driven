import { expect, test } from "bun:test";
import { prepareActiveClaudeField, selectedActiveField } from "../runtime/claude/active-field";
import { runPairedExport } from "../runtime/codex/paired-export";
import { runPairedField } from "../runtime/codex/paired-fields";
import { runPairedSession } from "../runtime/codex/paired-session";

test("a copied active field tag cannot select a Claude writer for a field, queue, registration or end", async () => {
  const token = { kind: "active-claude-field" } as const;
  const generation = crypto.randomUUID();
  const tip = "a".repeat(40);
  const spec = "alpha";
  const field = { action: "field", intent: { spec, key: "owner", value: "Alex" }, prior: null, generation } as const;
  const calls: string[] = [];
  const authorize = async () => {
    calls.push("authority");
    return { ok: true, value: true } as const;
  };
  expect(selectedActiveField(token, field)).toBeUndefined();
  expect((await runPairedField(token, field, authorize)).ok).toBeFalse();
  expect((await runPairedExport(token, { action: "sync", generation, tip }, authorize)).ok).toBeFalse();
  expect((await runPairedExport(token, { action: "drop", n: 1, generation, tip }, authorize)).ok).toBeFalse();
  expect((await runPairedSession(token, { action: "notice", spec, generation }, authorize)).ok).toBeFalse();
  expect(calls).toBeEmpty();
});

test("Claude field input cannot select an actor, authority, queue entry or approval turn", async () => {
  const intent = { spec: "alpha", key: "status", value: "paused" } as const;
  for (const key of ["expected", "actor", "approved", "turn", "generation", "caller", "selectionId", "read"]) {
    const extra = { [key]: "forged" };
    expect((await prepareActiveClaudeField({ action: "field", intent: { ...intent, ...extra } })).ok).toBeFalse();
    expect((await prepareActiveClaudeField({ action: "sync", ...extra })).ok).toBeFalse();
  }
});
