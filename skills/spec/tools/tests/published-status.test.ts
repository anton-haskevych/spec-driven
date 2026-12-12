import { expect, test } from "bun:test";
import { observationRequest } from "../commands/observe";
import { parseObservationInvocation } from "../runtime/codex/invocation";

const root = "/candidate";
function parse(skill: string, ...args: string[]) {
  const { command } = parseObservationInvocation([
    "--revision", "verified", "--skill", root + "/skills/" + skill + "/SKILL.md", "--", ...args,
  ], root);
  return observationRequest(command);
}

test("published status requires an explicit named read through the main skill or status alias", () => {
  const phase = { ok: true, value: { kind: "published-status", spec: "alpha", phase: "3a" } } as const;
  expect(parse("spec", "status", "alpha", "phase", "3a", "--published")).toEqual(phase);
  expect(parse("spec-status", "alpha", "Phase-3a!", "--published")).toEqual(phase);
  expect(parse("spec-status", "alpha", "--published")).toMatchObject({
    ok: true, value: { kind: "published-status", spec: "alpha" },
  });
  for (const local of [true, false]) {
    const flags = local ? ["--local"] : [];
    expect(parse("spec-status", "alpha", ...flags)).toMatchObject({
      ok: true, value: { kind: "status", name: "alpha", local },
    });
  }
});

test("published status refuses ambiguity, local data, other modes and write requests", () => {
  for (const args of [
    ["status"], ["status", "--local", "alpha"], ["status", "alpha", "--published"],
    ["status", "../alpha"], ["status", "alpha", "2", "3"], ["status", "alpha", "--json"],
    ["status", "alpha", "handoff"], ["context", "alpha"], ["board"], ["list"], ["execute", "alpha", "2"],
    ["claim", "take", "alpha", "2"], ["record", "sync"], ["update", "alpha"], ["handoff", "alpha"],
  ]) expect(parse("spec", ...args, "--published").ok, args.join(" ")).toBeFalse();
  expect(parse("spec-list", "table", "--published").ok).toBeFalse();
});
