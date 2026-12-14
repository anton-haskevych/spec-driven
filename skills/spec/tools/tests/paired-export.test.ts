import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedExport, type PairedExport } from "../runtime/codex/paired-export";

test("maintenance and file operations reject missing pins, broadened actions and supplied identities before discovery", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    cwd: "/fixture", revision: "sha256:" + "c".repeat(64), expectedOwn: { source: LOCAL_CODEX, id: "caller" },
    executionPath: "/package/skills/spec/SKILL.md",
    async read() { calls.push("select"); throw Error("unexpected selection"); },
  };
  const base = { generation: crypto.randomUUID(), tip: "a".repeat(40) };
  const unjoin = { ...base, action: "unjoin", spec: "alpha", head: "b".repeat(40), branch: "main" } as const;
  const sync = { ...base, action: "sync" } as const;
  const requests: PairedExport[] = [
    { ...unjoin, branch: "" }, { ...unjoin, head: "HEAD" }, { ...unjoin, spec: "../other" },
    { ...sync, generation: "" }, { ...base, action: "drop", n: 0 }, { ...base, action: "drop", n: 1.5 },
    { ...base, action: "status", tip: "main" }, { ...sync, tip: "tracking" },
    ...["actor", "files", "remove", "approved", "sessionId", "n"].map(key => ({ ...sync, [key]: true })),
  ];
  for (const op of requests) {
    expect(await runPairedExport(input, op, async () => {
      calls.push("authorize");
      return { ok: true, value: true };
    })).toEqual({ ok: false, reason: expect.stringContaining("exact authority") });
  }
  expect(calls).toBeEmpty();
});
