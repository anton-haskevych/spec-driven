import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { CodexInstallationReader } from "../runtime/codex/installation";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import type { Task } from "../runtime/codex/review-entry-native";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { planningAuthor } from "./codex-planning-fixture";
import { message } from "./codex-reviewer-receipts-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { own, quote, slug } from "./planning-fixture";

const reviewer = "independent-reviewer";
const ok = (value: unknown) => ({ ok: true, value } as const);
const user = (content: unknown) => ({ id: "input", type: "userMessage", content });
const text = (text: string) => [{ type: "text", text }];
type Turn = { id: string; status: "inProgress" | "completed" | "interrupted"; items: Record<string, unknown>[] };

type Threads = ReturnType<typeof planningAuthor>["threads"];
type Turns = Map<string, Turn[]>;

function cycleCatalog(cwd: string, packageRoot: string) {
  const inspected = inspectCandidate(packageRoot);
  if (!inspected.ok) throw Error(inspected.reason);
  const { root, version, revision } = inspected.value;
  const plugin = { id: "spec-driven@pilot", name: "spec-driven", installed: true, enabled: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skill = { name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md"), enabled: true, pluginId: plugin.id };
  const catalogCalls: string[] = [];
  const catalog: CodexInstallationReader = {
    source: { ...LOCAL_CODEX },
    async request(method, params, signal) {
      catalogCalls.push(method);
      if (signal.aborted || params.cwds.length !== 1 || params.cwds[0] !== cwd) throw Error("Wrong pilot");
      if (method === "plugin/installed") return ok({ marketplaces: [{ name: "pilot", plugins: [plugin] }], marketplaceLoadErrors: [] });
      if (method === "skills/list" && params.forceReload) return ok({ data: [{ cwd, skills: [skill], errors: [] }] });
      throw Error("Unexpected catalog request");
    },
  };
  return { catalog, catalogCalls, plugin, skill, revision };
}

function sessionReader(cwd: string, threads: Threads, turns: Turns) {
  const starts: string[] = [];
  let name: string | undefined;
  const sessionCalls: string[] = [];
  const evicted = new Set<string>();
  const loaded = () => Object.fromEntries(Object.entries(threads).filter(([id]) => !evicted.has(id)));
  const historicalReads: { id: string; includeTurns: boolean }[] = [];
  const request: ProbeRpc["request"] = async (method, params) => {
    sessionCalls.push(method);
    if (method === "thread/loaded/list") return ok({ data: Object.keys(loaded()), nextCursor: null });
    if (method === "thread/start" && params.cwd === cwd && !threads[reviewer]) {
      starts.push(method);
      threads[reviewer] = nativeThread(reviewer, cwd);
      return ok({ cwd, thread: { ...threads[reviewer].thread, ephemeral: false, turns: [] } });
    }
    const id = String(params.threadId);
    if (method === "thread/name/set" && id === reviewer && typeof params.name === "string") {
      name = params.name;
      return ok({});
    }
    if (method === "turn/start" && id === reviewer && !turns.has(id)) {
      starts.push(method);
      const active = { type: "active", activeFlags: [] };
      threads[id]!.thread.status = active;
      const turn = { id: "orientation", status: "inProgress" } as const;
      turns.set(id, [{ ...turn, items: [user(params.input)] }]);
      return ok({ turn });
    }
    const history = turns.get(id)!;
    if (method === "thread/read" && !threads[id]) return ok({ thread: null });
    if (method === "thread/read" && evicted.has(id)) historicalReads.push({ id, includeTurns: params.includeTurns === true });
    if (method === "thread/read") return ok({ thread: { ...threads[id]!.thread,
      ...(evicted.has(id) && { status: { type: "notLoaded" } }), ...(params.includeTurns === true && { turns: history ?? [] }),
      ...(id === reviewer && { name, ephemeral: false }) } });
    if (method === "thread/turns/list") {
      const ordered = params.sortDirection === "desc" ? history.toReversed() : history;
      return ok({ data: ordered.slice(0, Number(params.limit)), nextCursor: null });
    }
    if (method !== "thread/items/list") throw Error("Unexpected session request");
    const turn = history.find(t => t.id === params.turnId)!;
    const data = turn.items.slice(0, Number(params.limit)).map(item => ({ turnId: turn.id, item }));
    return ok({ data, nextCursor: data.length < turn.items.length ? String(data.length) : null });
  };
  return { request, starts, sessionCalls, evicted, loaded, historicalReads };
}

function reports(cwd: string, threads: Threads, turns: Turns, evicted: Set<string>) {
  const executions = new Map<string, { command: string; aggregatedOutput: string }>();
  function report(task: Task, answer: string | undefined) {
    const id = "child-" + task.task_name;
    if (task.fork_turns !== "none" || threads[id]) throw Error("Expected a new independent assignment");
    const child = nativeThread(id, cwd, reviewer);
    child.thread.forkedFromId = null;
    threads[id] = child;
    const execution = executions.get(task.task_name);
    if (execution) {
      for (const kind of ["started", "completed"]) turns.get(reviewer)!.at(-1)!.items.push({
        id: kind + "-" + id, type: "subAgentActivity", kind, agentThreadId: id, agentPath: "/root/" + task.task_name,
      });
    }
    const items = execution ? [
      { ...message("Reading my assignment.", "commentary"), id: "before" },
      { type: "commandExecution", id: "assignment", cwd, status: "completed", exitCode: 0, ...execution },
      { type: "commandExecution", id: "inspect", command: "cat docs/specs/cart/progress.md", cwd },
    ] : [user(text(task.message))];
    turns.set(id, [{ id: "turn-" + id, status: "completed", items: answer === undefined ? items : [...items, message(answer)] }]);
    return {
      evict() { evicted.add(id); },
      unload() { delete threads[id]; },
      reload() { threads[id] = child; },
    };
  }
  return { executions, report };
}

export function cycleHost(repo: TestRepo, pilot: WorkingCopy, runner: Runner, packageRoot?: string) {
  const cwd = realpathSync(pilot.dir);
  const legacyProjectDir = realpathSync(repo.dir);
  const { scope, threads, deps } = planningAuthor(cwd, legacyProjectDir);
  const { catalog, catalogCalls, plugin, skill, revision } = cycleCatalog(cwd, packageRoot ?? scope.root);
  const turns = new Map<string, Turn[]>();
  const selection = { type: "skill", name: skill.name, path: skill.path };
  const authorTurns: Turn[] = [];
  turns.set(own, authorTurns);
  function select(mode: "idea" | "prep") {
    const prior = authorTurns.at(-1);
    if (prior) prior.status = "completed";
    const request = mode === "idea" ? "idea " + quote : "prep " + slug;
    authorTurns.push({ id: mode, status: "inProgress", items: [user([...text(request), selection])] });
  }
  const { request, starts, sessionCalls, evicted, loaded, historicalReads } = sessionReader(cwd, threads, turns);
  const { executions, report } = reports(cwd, threads, turns, evicted);
  const observe: typeof deps.observe = input => fixtureObserver(loaded(), [])(input);
  const host = { cwd, revision, runner, catalog, env: deps.env, now: deps.now, observe,
    connect: async () => ({ ok: true, value: { request, close() {} } } as const) };
  function reply(id: string, question: string, answer: string) {
    const history = turns.get(id)!;
    const last = history.at(-1)!;
    last.status = "completed";
    last.items.push(message(question));
    history.push({ id: "reply-" + history.length, status: "inProgress", items: [user(text(answer))] });
  }
  function approve(question: string, step: "research" | "create" | "invite-review") {
    if (/reply exactly|Approve (research|create|invite-review)/.test(question)) throw Error("Unexpected approval code");
    const answer = step === "research" ? "Start local research" : step === "create" ? "Create it." : "Start independent review.";
    reply(own, question, answer);
  }
  function finishAuthor() {
    turns.get(own)!.at(-1)!.status = "completed";
    threads[own]!.thread.status = { type: "idle" };
  }
  return { host, request, threads, turns, executions, loaded, historicalReads, reviewer: { ...host, env: { CODEX_THREAD_ID: reviewer } },
    common: { cwd, legacyProjectDir, spec: slug, revision }, approve, finishAuthor, report, starts, catalogCalls, sessionCalls,
    answerAuthor: (question: string, answer: string) => reply(own, question, answer),
    decide: (question: string, answer: string) => reply(reviewer, question, answer), plugin, select };
}
