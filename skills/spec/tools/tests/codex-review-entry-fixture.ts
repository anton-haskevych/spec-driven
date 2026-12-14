import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { inspectCandidate } from "../runtime/codex/candidate";
import { launchPickup } from "../runtime/codex/pickup-native";
import { pendingPickup, pickupFile, reservePickup, type Pickup } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { runReviewEntry, type ReviewEntry } from "../runtime/codex/review-entry";
import type { Task } from "../runtime/codex/review-entry-native";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { planningAuthor } from "./codex-planning-fixture";
import { message, panelForPickup } from "./codex-reviewer-receipts-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { dir, own, plan, research, slug, stub } from "./planning-fixture";

function user(content: unknown) {
  return { type: "userMessage", id: "request", content };
}
type Turn = { id: string; status: string; items: Record<string, unknown>[] };
const text = (value: string) => [{ type: "text", text: value }];
const ok = (value: unknown) => ({ ok: true, value } as const);

async function fixture(repo: TestRepo, copy: WorkingCopy, runner: Runner) {
  const cwd = realpathSync(copy.dir);
  const original = realpathSync(repo.dir);
  const author = planningAuthor(cwd, original);
  const { root } = author.scope;
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const { revision, version } = assets.value;
  author.scope.revision = revision;
  const head = () => copy.git("rev-parse", "HEAD");
  stub(copy);
  copy.write(".claude/agents/integration-architect.md", "Check totals.");
  copy.commitAll("brief");
  author.approve("research", copy.git("rev-parse", "HEAD:" + dir + "/product-brief.md"));
  research(copy);
  copy.commitAll("research");
  author.approve("create", head());
  plan(copy);
  copy.commitAll("approved local plan");
  author.approve("invite-review", head());
  const p: Pickup = { schema: 2, mode: "review", cwd, original, root, revision, head: head(), spec: slug, outgoing: own };
  const file = pickupFile(cwd, runner);
  if (!reservePickup(file, p)) throw Error("cannot reserve");
  let brief: unknown;
  const launch = await launchPickup({ close() {}, async request(method, params) {
    if (method === "thread/start") return ok({ cwd, ...nativeThread("owner", cwd) });
    if (method !== "turn/start") throw Error("unexpected mock call");
    brief = params.input;
    return ok({ turn: { id: "review", status: "inProgress" } });
  } }, file, p, async () => ({ ok: true, value: true }));
  if (!launch.ok) throw Error(launch.reason);
  const panel = panelForPickup({ ...pendingPickup(file)!, orientation: "review" }, brief, true);
  const owner = panel.threads.get("owner")!;
  const active = { thread: { ...owner.thread, status: { type: "active", activeFlags: [] } } };
  const sessions: Record<string, unknown> = { owner: active, [own]: nativeThread(own, cwd) };
  const turns: Turn[] = [{ id: "review", status: "inProgress", items: [user(brief)] }];
  const history = new Map<string, Turn[]>([["owner", turns]]);
  const plugin = { id: "spec-driven@fixture", name: "spec-driven", installed: true, enabled: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skills = [{ pluginId: plugin.id, name: "spec-driven:spec", enabled: true, path: join(root, "skills/spec/SKILL.md") }];
  const methods = new Set<string>();
  const request: ProbeRpc["request"] = async (method, params) => {
    methods.add(method);
    if (method === "plugin/installed") return ok({ marketplaces: [{ name: "fixture", plugins: [plugin] }], marketplaceLoadErrors: [] });
    if (method === "skills/list") return ok({ data: [{ cwd, skills, errors: [] }] });
    const id = String(params.threadId);
    const thread = id === "owner" ? active.thread : id === own ? nativeThread(own, cwd).thread : panel.threads.get(id)!.thread;
    const rows = id !== own ? history.get(id)! : author.turns.toReversed().map(({ id }) => ({
      id, status: "completed", items: [user(text(author.messages.get(id)!)), ...author.questions.has(id) ? [message(author.questions.get(id)!)] : []],
    }));
    if (method === "thread/read") return ok({ thread: { ...thread, ...(params.includeTurns ? { turns: rows } : {}) } });
    if (method === "thread/turns/list") {
      const sorted = params.sortDirection === "desc" ? rows.toReversed() : rows;
      return ok({ data: sorted.slice(0, Number(params.limit)), nextCursor: null });
    }
    if (method !== "thread/items/list") throw Error("unexpected native call");
    const turn = rows.find(t => t.id === params.turnId)!;
    return ok({ data: turn.items.slice(0, Number(params.limit)).map(item => ({ turnId: turn.id, item })), nextCursor: null });
  };
  const host = { cwd, runner, env: { CODEX_THREAD_ID: "owner" }, now: author.deps.now, observe: fixtureObserver(sessions, []),
    connect: async () => ({ ok: true, value: { request, close() {} } } as const) };
  const step: ReviewEntry = { spec: slug, revision, head: p.head, prompts: author.decisions, slots: [2, 2, 5], assignments: {} };
  const run = () => runReviewEntry(step, host);
  function assign({ task_name, message: prompt }: Task) {
    const seat = panel.seats.find(s => s.role === task_name.replaceAll("_", "-"));
    const id = seat?.delegate?.session.id ?? task_name;
    const child = nativeThread(id, cwd, "owner");
    child.thread.forkedFromId = null;
    panel.threads.set(id, child);
    const final = seat ? panel.rows.get(id)![1]!.item : message("Preserve parity.");
    history.set(id, [{ id: "turn-" + id, status: "completed", items: [user(text(prompt)), final] }]);
    step.assignments[task_name] = { id };
  }
  function answer(question: string, reply: string) {
    const last = turns.at(-1)!;
    last.items.push(message(question));
    last.status = "completed";
    turns.push({ id: "answer-" + turns.length, status: "inProgress", items: [user(text(reply))] });
  }
  return { step, run, head, file, host, author, plugin, sessions, methods, history, assign, answer, record: panel.record };
}

export async function checkReviewEntry(repo: TestRepo, copy: WorkingCopy, runner: Runner) {
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const f = await fixture(repo, copy, runner);
  const { step, run, host, author, history, assign, answer, record } = f;
  const approval = author.decisions.at(-1)!;
  author.messages.set(approval.turn, "No");
  expect((await run()).kind).toBe("blocked");
  author.messages.set(approval.turn, approval.userText);
  host.env.CODEX_THREAD_ID = own;
  expect((await run()).kind).toBe("blocked");
  host.env.CODEX_THREAD_ID = "owner";
  f.plugin.enabled = false;
  expect((await run()).kind).toBe("blocked");
  f.plugin.enabled = true;
  f.sessions.other = nativeThread("other", host.cwd);
  expect((await run()).kind).toBe("blocked");
  delete f.sessions.other;
  const first = await run();
  if (first.kind !== "delegate") throw Error(JSON.stringify(first));
  expect(first.orientation).toContain("Verified local pickup");
  expect(first.batches).toHaveLength(1);
  expect(first.tasks).toHaveLength(2);
  expect(first.seats.every(s => s.status === "unavailable")).toBeTrue();
  first.tasks.forEach(assign);
  const rest = await run();
  if (rest.kind !== "delegate") throw Error(JSON.stringify(rest));
  expect(rest.tasks.map(t => t.task_name)).toEqual(["council_3", "council_4"]);
  rest.tasks.forEach(assign);
  const reservation = pendingPickup(f.file);
  const preserved = () => {
    expect(f.head()).toBe(step.head);
    expect(pendingPickup(f.file)).toEqual(reservation);
    expect(copy.git("status", "--porcelain")).toBe("");
  };
  step.assignments.council_2 = null;
  const partial = await run();
  expect(partial.kind).toBe("blocked");
  expect(partial.reports).toHaveLength(3);
  expect(partial.seats[1]?.status).toBe("missing");
  preserved();
  assign(first.tasks[1]!);
  expect((await run()).kind).toBe("verify-council");
  const fork = "Round or truncate? Rounding preserves parity.";
  step.council = { questions: [fork], context: { graph: slug, phaseTable: "1 Discounts", ledgerPaths: [], playbooks: "", lessons: "" } };
  const question = await run();
  if (question.kind !== "decision") throw Error(JSON.stringify(question));
  expect(question.seats).toHaveLength(4);
  preserved();
  answer(question.question, "Round");
  const panel = await run();
  if (panel.kind !== "delegate") throw Error(JSON.stringify(panel));
  expect(panel.tasks).toHaveLength(5);
  expect(panel.batches.map(b => b.requested.length)).toEqual([2, 2, 5]);
  expect(panel.tasks[1]?.message).toContain(".claude/agents/integration-architect.md");
  panel.tasks.forEach(assign);
  history.get("a")![0]!.items[1] = message(" ");
  history.get("b")![0]!.items.pop();
  history.get("b")![0]!.status = "interrupted";
  step.assignments.integration_architect = { id: "b", timedOut: true };
  step.assignments.prior_art_reviewer = null;
  history.get("c")![0]!.items.pop();
  history.get("d")![0]!.status = "failed";
  const gaps = await run();
  expect(gaps.kind).toBe("blocked");
  expect(gaps.seats.slice(4).map(s => s.status)).toEqual(["empty", "timeout", "idle", "failed", "missing"]);
  expect(gaps.reports).toHaveLength(4);
  preserved();
  panel.tasks.forEach(assign);
  history.get("c")![0]!.items[0] = user(text("copied assignment"));
  const invalid = await run();
  expect(invalid.kind).toBe("blocked");
  expect(invalid.seats[6]?.status).toBe("uncertain");
  expect(invalid.reports).toHaveLength(8);
  assign(panel.tasks[2]!);
  expect((await run()).kind).toBe("synthesize");
  step.synthesis = { questions: [], commit: record };
  expect((await run()).kind).toBe("blocked");
  preserved();
  step.synthesis.questions = ["integration-architect — Keep separate or combine?"];
  const second = await run();
  if (second.kind !== "decision") throw Error(JSON.stringify(second));
  answer(second.question, "Keep separate");
  const ready = await run();
  expect(ready.kind).toBe("blocked");
  expect(ready.rows).toEqual(["answered | " + fork + " | Round", "answered | integration-architect — Keep separate or combine? | Keep separate"]);
  preserved();
  record.text = record.text.replace("- none", ready.rows.map(row => "- " + row).join("\n"));
  const result = await run();
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(result.value).toBe(f.head());
  expect(copy.git("rev-parse", "HEAD^")).toBe(step.head);
  expect(copy.git("diff", "--name-only", step.head)).toBe(dir + "/" + record.path);
  expect(copy.git("show", "HEAD:" + dir + "/" + record.path)).toBe(record.text.trim());
  expect(pendingPickup(f.file)).toBeUndefined();
  expect((await run()).kind).toBe("blocked");
  expect([...f.methods].sort()).toEqual(["plugin/installed", "skills/list", "thread/items/list", "thread/read", "thread/turns/list"]);
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
}
