import { expect } from "bun:test";
import { join } from "node:path";
import type { ConfirmedAnswer, QuestionRequest } from "../commands/managed-questions";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { captureActiveCodex } from "../runtime/codex/active-capture";
import { boardDecisionPrompt } from "../runtime/codex/board-decision";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedQuestion, type QuestionScope } from "../runtime/codex/paired-questions";
import type { PlanningReads } from "../runtime/codex/planning-decisions-native";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { asyncStubRunner } from "./stub-runner";

function evidence(port: RecordPort, cwd: string, actor: ConfirmedAnswer["actor"], target: ConfirmedAnswer["target"], turn: string) {
  const phase = port.readBlob(target.phaseVersion);
  const question = port.readBlob(target.questionVersion);
  if (!phase.ok || !question.ok) throw Error("missing decision documents");
  const questionTurn = "prompt-" + target.id;
  const prompt = boardDecisionPrompt({
    actor, target, by: "spec-tests", projectDir: cwd, questionTurn, phaseBlob: phase.value, questionBlob: question.value,
  });
  if (!prompt.ok) throw Error(prompt.reason);
  const { binding, kind, question: message } = prompt.value;
  const text = kind === "approval" ? "I approve this gate." : "Keep the original.";
  const receipt = { turn, questionTurn, binding, userText: text };
  const thread = nativeThread(actor.ref.id, cwd);
  const active = { type: "active", activeFlags: [] };
  thread.thread.status = active;
  const selected: { type: "skill"; name: string; path: string }[] = [];
  const live = { text: receipt.userText, prompt: message, selected };
  const current = () => ({ id: "reply", type: "userMessage", content: [{ type: "text", text: live.text }, ...live.selected] });
  const history: PlanningReads = { async request(method, params) {
    if (params.threadId !== actor.ref.id) throw Error("wrong thread");
    if (method === "thread/read") return { ok: true, value: { thread: { ...thread.thread,
      turns: params.includeTurns ? [{ id: turn, status: "inProgress", items: [current()] }] : [],
    } } };
    if (method === "thread/turns/list") return { ok: true, value: { data: [
      { id: turn, status: "inProgress" }, { id: questionTurn, status: "completed" },
    ].slice(0, Number(params.limit)), nextCursor: null } };
    const turnId = params.turnId;
    const input = turnId === turn ? current() : { id: "user", type: "userMessage", content: [{ type: "text", text: "Check the phase" }] };
    const final = { id: "assistant", type: "agentMessage", phase: "final_answer", text: live.prompt };
    const data = [{ turnId, item: input }, ...(turnId === questionTurn ? [{ turnId, item: final }] : [])];
    return { ok: true, value: { data, nextCursor: null } };
  } };
  return { history, receipt, live, text };
}

export async function pairedQuestions(repo: TestRepo, runner: Runner) {
  const { cwd, common, caller, claudeRoot, codexRoot, revision, generation, installations, activity, handoff } = pairedFixture(repo, runner);
  const port = gitRecordPort(gitAt(cwd, runner));
  if (!port) throw Error("missing record port");
  const spec = "alpha";
  const upgrade = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  if (upgrade.kind !== "landed") throw Error(upgrade.kind);
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const version = (path: string) => origin("rev-parse", RECORD_REF + ":" + path);
  const doc = (path: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const pins = (phase: string) => ({ generation, spec, phase,
    specVersion: version(specDocPath(spec)), phaseVersion: version(phaseDocPath(spec, phase)) });
  const claude = await caller("claude");
  const { originKey } = claude.base.expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  const fromClaude: typeof runPairedQuestion = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-questions.ts"))).runPairedQuestion;
  const scopes: QuestionScope[] = [];
  const authorize = async (scope: QuestionScope) => {
    scopes.push(scope);
    return { ok: true, value: true } as const;
  };
  const park = { ...pins("1"), action: "park", question: "Approve this design?", recommend: "Use green." } as const;
  const askClaude = (op: QuestionRequest) => fromClaude(claude.selection, op, { authorize }, claude.deps);
  const main = origin("rev-parse", "main");
  expect((await askClaude({ ...park, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect(await askClaude(park)).toMatchObject({ ok: true, value: { kind: "landed" }, attemptedBy: claude.actor });
  expect(scopes.at(-1)).toEqual({ cwd, common, claudeRoot, codexRoot, revision, operation: park, runtime: "claude",
    own: claude.actor.ref, holder: { host: claude.actor.host, user: "spec-tests" }, executionPath: claudeRoot, selectionId: activity.claude });
  const first = questionDocPath(spec, "q1");
  expect(doc(first)).toMatchObject({ kind: "gate", askedBySession: claude.actor, question: park.question });
  const unpark = { ...pins("1"), action: "unpark", id: "q1", questionVersion: version(first) } as const;
  const gate = evidence(port, cwd, codex.actor, unpark, activity.codex);
  const confirmed = () => runPairedQuestion(codex.selection, unpark, { authorize, receipt: gate.receipt },
    { ...codex.deps, history: gate.history });
  const tip = origin("rev-parse", RECORD_REF);
  expect((await runPairedQuestion(codex.selection, unpark, {
    receipt: gate.receipt, async authorize() { return { ok: false, reason: "denied" }; },
  }, { ...codex.deps, history: gate.history })).ok).toBeFalse();
  expect((await fromClaude(claude.selection, unpark, { authorize, receipt: gate.receipt },
    { ...claude.deps, history: gate.history })).ok).toBeFalse();
  gate.live.text = "Yes";
  expect((await confirmed()).ok).toBeFalse();
  gate.live.text = gate.receipt.userText;
  activity.codex = "different-turn";
  expect((await confirmed()).ok).toBeFalse();
  activity.codex = gate.receipt.turn;
  const skill = activity.selected;
  activity.selected = handoff;
  expect((await confirmed()).ok).toBeFalse();
  activity.selected = skill;
  gate.live.selected.push({ type: "skill", name: skill.name, path: skill.path });
  expect((await confirmed()).ok).toBeFalse();
  const catalog = codex.deps.catalogs?.().codex;
  if (!catalog) throw Error("missing test catalog");
  const daemon = { status: "running", socketPath: "/fixture.sock", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const capture = await captureActiveCodex(codex.selection, undefined, {
    env: codex.deps.env,
    runner: asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]),
    async connect() {
      return { ok: true, value: { close() {}, async request(method, params) {
        if (method === "plugin/installed" || method === "skills/list") {
          return catalog.request(method, { cwds: [cwd] }, new AbortController().signal);
        }
        if (method === "thread/read" || method === "thread/turns/list") return gate.history.request(method, params);
        throw Error("unexpected method");
      } } };
    },
  });
  if (!capture.ok) throw Error(capture.reason);
  const observed: InstalledSelection = {
    ...codex.selection, async read(dir, source, signal) {
      if (source.runtime !== "codex") return codex.selection.read(dir, source, signal);
      const row = await capture.value.refresh(signal);
      return row.ok ? { ok: true, value: { source, cwd, state: "complete", sessions: [row.value] } } : row;
    },
  };
  const approve = () => runPairedQuestion(observed, unpark, { authorize, receipt: gate.receipt }, { ...codex.deps, history: gate.history });
  expect(origin("rev-parse", RECORD_REF)).toBe(tip);
  expect(await approve()).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "landed" } });
  expect(doc(first)).toMatchObject({ askedBySession: claude.actor, answer: { actor: codex.actor, text: gate.text } });
  expect((await approve()).ok).toBeFalse();

  const ask = { ...pins("2"), action: "ask", question: "Which option?" } as const;
  expect((await runPairedQuestion(codex.selection, ask, { async authorize() {
    activity.codex = "replacement";
    return { ok: true, value: true };
  } }, codex.deps)).ok).toBeFalse();
  expect(await runPairedQuestion(codex.selection, ask, { authorize }, codex.deps)).toMatchObject({ ok: true, attemptedBy: codex.actor });
  const second = questionDocPath(spec, "q2");
  const target = { ...pins("2"), action: "answer", id: "q2", questionVersion: version(second) } as const;
  activity.codex = "answer";
  const reply = evidence(port, cwd, codex.actor, target, activity.codex);
  expect(await runPairedQuestion(codex.selection, target, { authorize, receipt: reply.receipt },
    { ...codex.deps, history: reply.history })).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(doc(second)).toMatchObject({ askedBySession: codex.actor, answer: { actor: codex.actor, text: reply.text } });
  for (const { actor } of [claude, codex]) expect(doc(sessionDocPath(actor.ref))).toMatchObject(actor);
  expect(version(phaseDocPath(spec, "1"))).toBe(park.phaseVersion);
  expect(version(phaseDocPath(spec, "2"))).toBe(ask.phaseVersion);
  expect(origin("rev-parse", "main")).toBe(main);
  expect(activity.sends).toBe(4);
}
