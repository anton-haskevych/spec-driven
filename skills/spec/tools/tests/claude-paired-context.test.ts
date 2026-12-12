import { expect, test } from "bun:test";
import { claudeResumeTarget, runClaudePairedContext } from "../runtime/claude/paired-context";

test("Claude orientation uses the explicit phase from one context interpolation", () => {
  for (const request of ["resume checkout 2d\n", "checkout phase 2d RESUME!", "resume checkout phase-2d"]) {
    expect(claudeResumeTarget(request)).toEqual({ mode: "resume", spec: "checkout", phase: "2d" });
  }
});

test("ambiguous targets and other operations refuse before opening any reader", async () => {
  const cwd = "/fixture";
  const generation = crypto.randomUUID();
  for (const request of [
    "", "resume", "resume checkout", "resume checkout next", "resume checkout 2 3", "resume ../other 1",
    "resume checkout 2 --confirmed", "execute checkout 2", "checkout 2", "status checkout 2 --published",
    "resume checkout 2\nhandoff checkout", "update checkout 2", "resume checkout 2 execute",
  ]) {
    expect(claudeResumeTarget(request)).toBeUndefined();
    expect(await runClaudePairedContext({ cwd, request, generation })).toMatchObject({ ok: false, reason: expect.stringContaining("resume <spec>") });
  }
  expect(await runClaudePairedContext({ cwd, request: "resume checkout 2", generation: "" }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("generation") });
});
