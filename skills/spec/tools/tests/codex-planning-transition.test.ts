import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { matchesPlanningStep, verifyPlanningTurns } from "../runtime/codex/planning-evidence";
import { verifyPlanningTransition, type PlanningTransition } from "../runtime/codex/planning-transition";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { pilotRunner, nativeThread } from "./codex-fixture";
import { planningAuthor } from "./codex-planning-fixture";
import { createTree, type Tree } from "./tree";

let pilot: Tree, original: Tree;
let fixture: ReturnType<typeof planningAuthor>;
let create: PlanningTransition;
const head = "a".repeat(40);

beforeEach(() => {
  pilot = createTree();
  original = createTree();
  mkdirSync(join(pilot.root, ".git"));
  fixture = planningAuthor(realpathSync(pilot.root), realpathSync(original.root));
  fixture.deps.runner = pilotRunner(fixture.scope.cwd, fixture.scope.original, head);
  fixture.approve("research", "b".repeat(40));
  create = fixture.approve("create", head);
});
afterEach(() => { pilot.cleanup(); original.cleanup(); });

function turns(request: ProbeRpc["request"] = fixture.request) {
  return verifyPlanningTurns({ request, close() {} }, fixture.evidence);
}

test("the authority binds project, package, exact author and each separate gate", () => {
  const { scope, evidence, decisions } = fixture;
  const matches = () => matchesPlanningStep(evidence, scope, "create");
  expect(matches()).toBe(true);
  for (const key of ["cwd", "original", "root", "revision", "spec"] as const) {
    expect(matchesPlanningStep(evidence, { ...scope, [key]: "other" }, "create")).toBe(false);
  }
  const author = { ...scope.author, source: { ...scope.author.source, key: "other" } };
  expect(matchesPlanningStep(evidence, { ...scope, author }, "create")).toBe(false);
  expect(matchesPlanningStep(evidence, scope, "invite-review")).toBe(false);
  expect(matchesPlanningStep(evidence, scope, "research")).toBe(false);
  const approved = decisions[1]!;
  for (const delta of [{ turn: "" }, { turn: decisions[0]!.turn }, { userText: " " }, { subject: "HEAD" }]) {
    decisions[1] = { ...approved, ...delta };
    expect(matches()).toBe(false);
  }
  decisions.pop();
  expect(matches()).toBe(false);
});

test("distinct decisions must be observed on this root, with the last one active", async () => {
  expect((await turns()).ok).toBe(true);
  fixture.approve("invite-review", "c".repeat(40));
  expect((await turns()).ok).toBe(true);
  fixture.turns.reverse();
  expect((await turns()).ok).toBe(false);
});

test.each(["interrupted", "failed", "completed", "unknown"])("author turn status %s cannot approve creation", async (status) => {
  fixture.turns[0]!.status = status;
  expect((await turns()).ok).toBe(false);
});

test.each(["steering", "text", "later", "earlier", "delegate", "fork", "idle", "partial", "missing", "wrong-kind"])(
  "%s evidence cannot stand in for the original user decisions", async (when) => {
    const { author, decisions, turns: history, messages } = fixture;
    if (when === "text") messages.set(decisions[0]!.turn, "No.");
    if (when === "later") history.unshift({ id: "resumed", status: "inProgress" });
    if (when === "earlier") history[1]!.status = "interrupted";
    if (when === "delegate") author.thread.parentThreadId = "another";
    if (when === "fork") author.thread.forkedFromId = "another";
    if (when === "idle") author.thread.status = { type: "idle" };
    const result = await turns(async (method, params) => {
      if (method !== "thread/items/list" || !["steering", "partial", "missing", "wrong-kind"].includes(when)) {
        return fixture.request(method, params);
      }
      if (when === "missing") return { ok: false, reason: "lost" };
      const turnId = String(params.turnId);
      const item = { id: "user-" + turnId, type: when === "wrong-kind" ? "agentMessage" : "userMessage", content: [{ type: "text", text: messages.get(turnId) }] };
      const data = [{ turnId, item }];
      if (when === "steering") data.push({ turnId, item: { ...item, id: "steering", content: [{ type: "text", text: "Wait!" }] } });
      return { ok: true, value: { data, nextCursor: when === "partial" ? "more" : null } };
    });
    expect(result.ok).toBe(false);
  },
);

test.each(["idle", "gone", "waiting", "competitor", "package"])("late %s blocks creation before checking files", async (change) => {
  const { deps, threads, author, scope, calls } = fixture;
  deps.readUserDecisions = async () => ({ ok: true, value: fixture.evidence });
  const connect = deps.connectAuthor;
  deps.connectAuthor = async (endpoint) => {
    const connection = await connect(endpoint);
    if (!connection.ok) return connection;
    return { ok: true, value: { ...connection.value, close() {
      connection.value.close();
      if (change === "idle") author.thread.status = { type: "idle" };
      if (change === "gone") delete threads[scope.author.id];
      if (change === "waiting") author.thread.status = { type: "systemError" };
      if (change === "competitor") threads.other = nativeThread("other", scope.cwd);
      if (change === "package") deps.assets.revision = "newer";
    } } };
  };
  const result = await verifyPlanningTransition(create, deps);
  expect(!result.ok && result.reason).toContain(change === "competitor" ? "occupies" : "changed");
  expect(calls.at(-1)).toBe("close");
});
