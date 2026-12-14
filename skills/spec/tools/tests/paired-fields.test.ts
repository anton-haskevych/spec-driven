import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedField, type PairedField } from "../runtime/codex/paired-fields";

test("field changes without an exact prior and a single supported operation stop before discovery", async () => {
  const calls: string[] = [];
  const selection: InstalledSelection = {
    expectedOwn: { source: LOCAL_CODEX, id: "session" }, cwd: "/project",
    executionPath: "/candidate/skills/spec/SKILL.md", revision: "sha256:" + "f".repeat(64),
    async read() { calls.push("read"); throw Error("unexpected selection"); },
  };
  const authorize = async () => { calls.push("authorize"); return { ok: true, value: true } as const; };
  const intent = { spec: "alpha", key: "owner", value: "Taras" } as const;
  const operation: PairedField = { action: "field", generation: crypto.randomUUID(), prior: null, intent };
  for (const patch of [
    { action: "sync" }, { generation: "" }, { prior: undefined }, { prior: false }, { prior: " owner " },
    { intent: { ...intent, key: "future" } }, { intent: { ...intent, expected: null } }, { outcome: "allowed" },
    { intent: { ...intent, spec: "../alpha" } }, { intent: { ...intent, key: "focus" } },
    { intent: { ...intent, value: "another\noperation" } }, { intent: { ...intent, focus: "add" } },
  ]) {
    const request = Object.assign(structuredClone(operation), patch);
    expect((await runPairedField(selection, request, authorize)).ok).toBeFalse();
  }
  expect(calls).toBeEmpty();
});
