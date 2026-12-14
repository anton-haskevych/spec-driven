import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedPlan, type PairedPlan } from "../runtime/codex/paired-plan";

test("a join or plan edit requires an exact target, operation and prior board tip before selecting a writer", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    expectedOwn: { source: LOCAL_CODEX, id: "caller" }, executionPath: "/package/skills/spec/SKILL.md",
    revision: "sha256:" + "a".repeat(64), cwd: "/fixture",
    async read() { calls.push("select"); throw Error("unexpected discovery"); },
  };
  const generation = crypto.randomUUID();
  const spec = "alpha";
  const join = { action: "join", spec, main: "a".repeat(40), originKey: "b".repeat(64),
    defaultBranch: "main", expectedTip: null, generation } as const;
  const edit = { action: "plan", command: "task", generation, expectedTip: "c".repeat(40),
    intent: { spec, phase: "1", action: "edit", task: "1.1", text: "Approved task" } } as const;
  const missing = structuredClone(join);
  Reflect.deleteProperty(missing, "expectedTip");
  const widened = { ...edit, intent: { ...edit.intent, by: "peer" } };
  const cases: PairedPlan[] = [
    missing, widened, { ...join, expectedTip: "HEAD" }, { ...join, originKey: "" }, { ...join, main: "main" },
    { ...join, spec: "../other" }, { ...edit, expectedTip: "earlier" }, { ...edit, generation: "" },
    { ...edit, intent: { ...edit.intent, text: "" } },
    ...["actor", "prior", "approved", "fromTree", "tidy"].map(key => ({ ...join, [key]: true })),
  ];
  for (const request of cases) {
    const result = await runPairedPlan(input, request, async () => {
      calls.push("authorize");
      return { ok: true, value: true };
    });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("exact spec") });
  }
  expect(calls).toBeEmpty();
});
