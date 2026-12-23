import { expect, test } from "bun:test";
import { atWorkNow } from "../crew/at-work";
import type { Worker } from "../crew/rules/crews";
import type { Liveness } from "../runtime/liveness";
import { heldClaim } from "./factories";
import { strictRunner } from "./stub-runner";

const row = (target: string, more: Partial<Worker> = {}): Worker => ({ id: "w" + target, project: "crm", run: "r1", host: "claude", kind: "execute", spec: "tags", target, title: `tags execute ${target}`,
  madeAt: 0, state: "started", session: "c0ffee1" + target, ...more });

test("whoever has a place holds its phase, and what depends on it is told why", () => {
  const workers = [row("1"), row("2", { state: "uncertain", session: undefined }), row("3", { state: "ended", closing: {} }), row("B", { kind: "babysit", run: undefined })];
  const seen = new Map<string, Liveness>([["w1", { kind: "running" }]]);
  const claims = [heldClaim("live", { spec: "tags", phase: "1", sessionId: "c0ffee11-full" }), heldClaim("remote", { spec: "tags", phase: "pr-C", sessionId: "somebody" })];
  const { holds, claims: held, awaited, closed } = atWorkNow({ workers, seen, world: { claims, states: new Map(), layouts: new Map() }, specs: ["tags"], root: "/crm", runner: strictRunner([]) });
  expect(holds.map(({ target, liveness }) => [target.kind, target.id, liveness.kind])).toEqual([["execute", "1", "running"], ["execute", "2", "unknown"], ["babysit", "B", "unknown"]]);
  expect(held).toMatchObject([{ target: { id: "1" }, liveness: { kind: "running" } }, { target: { kind: "babysit", id: "C" }, liveness: { kind: "unknown" } }]);
  expect(awaited).toMatchObject([{ phase: "1", reason: expect.stringContaining("Tried again when it ends") }, { phase: "2", reason: expect.stringContaining("it is starting") }]);
  expect(closed.again).toEqual([{ spec: "tags", phase: "3" }]);
});
