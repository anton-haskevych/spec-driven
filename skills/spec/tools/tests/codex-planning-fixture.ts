import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { planningApproval, readPlanningDecisions } from "../runtime/codex/planning-decisions";
import type { PlanningEvidence, PlanningScope, PlanningStep } from "../runtime/codex/planning-evidence";
import type { PlanningDeps, PlanningTransition } from "../runtime/codex/planning-transition";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { own, slug } from "./planning-fixture";
import { notARepoRunner } from "./stub-runner";

export function planningAuthor(cwd: string, original: string) {
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const scope: PlanningScope = { cwd, original, root, revision: "expected", spec: slug, author: { source: LOCAL_CODEX, id: own } };
  const active = { type: "active", activeFlags: [] };
  const author = nativeThread(own, cwd);
  author.thread.status = active;
  const threads: Record<string, typeof author> = { [own]: author };
  const decisions: PlanningEvidence["decisions"][number][] = [];
  const evidence: PlanningEvidence = { scope, decisions };
  const turns = [{ id: "initial", status: "inProgress" }];
  const messages = new Map([["initial", "Plan the discount change."]]);
  const questions = new Map<string, string>();
  const calls: string[] = [];
  const request: ProbeRpc["request"] = async (method, params) => {
    calls.push(method);
    if (params.threadId !== own) throw Error("another author");
    if (method === "thread/read") return { ok: true, value: author };
    if (method === "thread/turns/list") return { ok: true, value: { data: turns, nextCursor: null } };
    if (method !== "thread/items/list") throw Error("unexpected request");
    const turnId = String(params.turnId);
    const item = { id: "user-" + turnId, type: "userMessage", content: [{ type: "text", text: messages.get(turnId) }] };
    const final = { id: "agent-" + turnId, type: "agentMessage", phase: "final_answer", text: questions.get(turnId) };
    const data = [{ turnId, item }, ...(questions.has(turnId) ? [{ turnId, item: final }] : [])];
    return { ok: true, value: { data, nextCursor: null } };
  };
  const deps: PlanningDeps = {
    env: { CODEX_THREAD_ID: own }, assets: { root, revision: scope.revision, version: "test" },
    now: () => "2026-12-11T22:00:00Z", runner: notARepoRunner,
    observe: fixtureObserver(threads, []),
    readUserDecisions: () => readPlanningDecisions({ request }, scope, decisions),
    connectAuthor: async () => ({ ok: true, value: { request, close() { calls.push("close"); } } }),
  };
  function approve(step: PlanningStep, subject: string, head = subject): PlanningTransition {
    const turn = "turn-" + step;
    const prompt = { step, subject, proposal: "Keep both discounts.", questionTurn: turns[0]!.id, turn };
    const { question, reply } = planningApproval(scope, prompt);
    questions.set(prompt.questionTurn, question);
    decisions.push({ ...prompt, userText: reply });
    turns[0]!.status = "completed";
    turns.unshift({ id: turn, status: "inProgress" });
    messages.set(turn, reply);
    return { cwd, legacyProjectDir: original, revision: scope.revision, spec: slug, step, head };
  }
  return { scope, threads, author, evidence, decisions, turns, messages, questions, calls, request, deps, approve };
}
