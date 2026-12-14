import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedSession, type SessionOperation, type SessionReceipt } from "../runtime/codex/paired-session";

test("session operations cannot import identities, skip a plan receipt or end an unseen registration", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    cwd: "/fixture", revision: "sha256:" + "a".repeat(64), executionPath: "/fixture/skills/spec/SKILL.md",
    expectedOwn: { source: LOCAL_CODEX, id: "session" },
    async read() { calls.push("read"); throw Error("unexpected read"); },
  };
  const target = { generation: crypto.randomUUID(), spec: "alpha" };
  const receipt: SessionReceipt = {
    ...target, cwd: input.cwd, common: "/fixture/.git", selectionId: "active", who: "tester",
    actor: { ref: input.expectedOwn, host: "fixture" }, branch: "main", planVersion: 1,
    specVersion: "1".repeat(40), phaseVersions: ["2".repeat(40)], sessionVersion: null,
  };
  const register = { ...target, receipt, action: "register", mode: "review" } as const;
  const missing = structuredClone(register);
  Reflect.deleteProperty(missing, "receipt");
  const cases: SessionOperation[] = [
    missing, { ...register, generation: crypto.randomUUID() }, { ...register, spec: "other" },
    { ...register, title: "hidden\nline" }, { ...target, receipt, action: "end" }, { ...target, receipt, action: "stamp" },
    { ...target, action: "notice", spec: "../other" }, { ...target, action: "notice", generation: "" },
    ...["actor", "session", "source", "who", "planVersion"].map(key => ({ ...register, [key]: "forged" })),
  ];
  for (const operation of cases) {
    const result = await runPairedSession(input, operation, async () => {
      calls.push("authorize");
      return { ok: true, value: true };
    });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("exact session operation") });
  }
  expect(calls).toBeEmpty();
});
