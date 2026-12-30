import { expect, test } from "bun:test";
import { atWorkNow } from "../crew/at-work";
import type { OriginTips } from "../crew/origin-branches";
import type { Worker } from "../crew/rules/crews";
import { specLayout } from "../pr/groups";
import { specFixture } from "./board-factories";
import { task } from "./record-factories";
import { phaseState, phaseEdges, heldClaim } from "./factories";
import { strictRunner } from "./stub-runner";

const row = (target: string, more: Partial<Worker> = {}): Worker => ({ id: "w" + target, project: "crm", run: "r1", host: "claude", kind: "execute", spec: "tags", target, title: `tags execute ${target}`,
  madeAt: 0, state: "started", session: "c0ffee1" + target, ...more });

test("whoever has a place holds its phase, and what depends on it is told why", () => {
  const workers = [row("1"), row("2", { state: "uncertain", session: undefined }), row("3", { state: "ended", closing: {} }), row("B", { kind: "babysit", run: undefined })];
  const seen = new Map([["w1", { liveness: { kind: "running" as const } }]]);
  const claims = [heldClaim("live", { spec: "tags", phase: "1", sessionId: "c0ffee11-full" }), heldClaim("remote", { spec: "tags", phase: "pr-C", sessionId: "somebody" })];
  const { holds, claims: held, awaited, closed } = atWorkNow({ workers, seen, world: { claims, states: new Map(), layouts: new Map() }, specs: ["tags"], root: "/crm", runner: strictRunner([]) });
  expect(holds.map(({ target, liveness }) => [target.kind, target.id, liveness.kind])).toEqual([["execute", "1", "running"], ["execute", "2", "unknown"], ["babysit", "B", "unknown"]]);
  expect(held).toMatchObject([{ target: { id: "1" }, liveness: { kind: "running" } }, { target: { kind: "babysit", id: "C" }, liveness: { kind: "unknown" } }]);
  expect(awaited).toMatchObject([{ phase: "1", reason: expect.stringContaining("Tried again when it ends") }, { phase: "2", reason: expect.stringContaining("it is starting") }]);
  expect(closed.again).toEqual([{ spec: "tags", phase: "3" }]);
});

test("a ticked phase still owned by its worker holds consumers without another synchronous fetch", () => {
  const { state } = specFixture("tags", { phases: [phaseState({ id: "1", done: true, edges: phaseEdges({ declared: true, pr: "A" }) })] });
  const world = { states: new Map([["tags", state]]), claims: [], layouts: new Map([["tags", specLayout(state, { cutFrom: "base", shipAlone: [] })]]),
    phaseTasks: () => [task({ done: true, evidence: "a".repeat(40) + " on origin/feat/tags-pr-a" })] };
  const active = atWorkNow({ workers: [row("1")], seen: new Map(), world, specs: ["tags"], root: "/crm", runner: strictRunner([]) });
  expect(active.awaited).toMatchObject([{ spec: "tags", phase: "1" }]);
});

test("a preview goes by the branches that were listed last, and one that nobody listed leaves the work unread", () => {
  const { state } = specFixture("tags", { phases: [phaseState({ id: "1", done: true, edges: phaseEdges({ declared: true, pr: "A" }) })] });
  const recorded = "a".repeat(40), tip = "b".repeat(40);
  const runner = strictRunner([[["git", "--no-replace-objects", "merge-base", "--is-ancestor", recorded, tip], {}], [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/tags^{commit}"], { code: 1 }]]);
  const awaited = (listed: OriginTips["tip"]) => atWorkNow({ workers: [], seen: new Map(), specs: ["tags"], root: "/crm", runner, world: { states: new Map([["tags", state]]), claims: [],
    layouts: new Map([["tags", specLayout(state, { cutFrom: "base", shipAlone: [] })]]), phaseTasks: () => [task({ done: true, evidence: recorded + " on origin/feat/tags-pr-a" })],
    origin: { tip: listed, tips: () => { throw Error("not asked"); } } } }).awaited;
  expect(awaited(() => ({ ok: true, value: tip }))).toEqual([]);
  expect(awaited(() => ({ ok: false, reason: "not listed yet" }))).toMatchObject([{ phase: "1", reason: expect.stringContaining("not listed yet") }]);
});
