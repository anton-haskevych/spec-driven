import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { knownElsewhere } from "../claims/held";

test("only the claims of other computers are held elsewhere, also by a session with the same id", () => {
  const on = (machine: string, phase: string) => ({ project: "p", spec: "alpha", phase, session: "same", person: "anton", machine, cwd: "/w", takenAt: "2026-12-29T10:00:00Z", sha: "c" });
  expect(knownElsewhere([on(hostname(), "4"), on("desktop", "5")])).toMatchObject([{ claim: { phase: "5" }, status: "remote", holder: { host: "desktop" } }]);
});
