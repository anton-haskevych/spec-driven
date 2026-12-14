import { expect, test } from "bun:test";
import { observationRequest } from "../commands/observe";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedPrSync, type PairedPrSync, type PrSyncAuthority } from "../runtime/codex/paired-pr-sync";

test("a PR observation never authorizes the write path or a supplied verdict", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    cwd: "/fixture", revision: "sha256:" + "0".repeat(64), executionPath: "/package/skills/spec/SKILL.md",
    expectedOwn: { source: LOCAL_CODEX, id: "initiator" },
    async read() { calls.push("selection"); throw Error("unexpected selector"); },
  };
  const request: PairedPrSync = {
    action: "pr-sync", generation: crypto.randomUUID(), expectedTip: "a".repeat(40), spec: "alpha", group: "A",
    number: 12, branch: "feat/alpha-pr-a", headRefOid: "b".repeat(40),
  };
  const authority: PrSyncAuthority = {
    readPr() { calls.push("observation"); throw Error("unexpected observation"); },
    async authorize() { calls.push("approval"); throw Error("unexpected approval"); },
  };
  const invalid: PairedPrSync[] = [
    { ...request, number: 0 }, { ...request, group: "B" }, { ...request, spec: "../other" },
    { ...request, branch: "feat/other-pr-a" }, { ...request, headRefOid: "0".repeat(40) },
    { ...request, expectedTip: "main" }, { ...request, generation: "" }, { ...request, headRefOid: "abc123" },
    ...["actor", "observed", "readPr", "authorization", "state", "changes"].map(key => ({ ...request, [key]: "supplied" })),
  ];
  for (const operation of invalid) expect((await runPairedPrSync(input, operation, authority)).ok).toBeFalse();
  for (const key of ["authorize", "readPr"]) {
    const incomplete = { ...authority };
    Reflect.deleteProperty(incomplete, key);
    expect((await runPairedPrSync(input, request, incomplete)).ok).toBeFalse();
  }
  expect(calls).toBeEmpty();
  expect(observationRequest(["pr-sync", "alpha", "A"]).ok).toBeFalse();
  expect(observationRequest(["board", "--json", "--", "pr-sync", "alpha", "A"]).ok).toBeFalse();
});
