import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { inspectCandidate } from "../runtime/codex/candidate";
import { requestAuthorReview, resumeAuthorReview } from "../runtime/codex/author-review";
import type { Task } from "../runtime/codex/review-entry-native";
import { pendingPickup, pickupFile, recordPickup } from "../runtime/codex/pickup-state";
import { runPlanningEntry, type PlanningEntry } from "../runtime/codex/planning-entry";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";
import { planningAuthor } from "./codex-planning-fixture";
import { message, panelForPickup } from "./codex-reviewer-receipts-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { dir, own, research, slug, stub } from "./planning-fixture";

type Turn = { id: string; status: string; items: Record<string, unknown>[] };
const ok = (value: unknown) => ({ ok: true, value } as const);
const user = (content: unknown) => ({ type: "userMessage", id: "request", content });
const text = (value: string) => [{ type: "text", text: value }];
const active = { type: "active", activeFlags: [] };

async function fixture(repo: TestRepo, copy: WorkingCopy, runner: Runner) {
  const cwd = realpathSync(copy.dir);
  const legacyProjectDir = realpathSync(repo.dir);
  const author = planningAuthor(cwd, legacyProjectDir);
  const assets = inspectCandidate(author.scope.root);
  if (!assets.ok) throw Error(assets.reason);
  const { revision, version, root } = assets.value;
  const plugin = { id: "spec-driven@fixture", name: "spec-driven", installed: true, enabled: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skill = { pluginId: plugin.id, name: "spec-driven:spec", enabled: true, path: join(root, "skills/spec/SKILL.md") };
  const turns: Turn[] = [{ id: "prep", status: "inProgress", items: [
    user([...text("prep " + slug), { type: "skill", name: skill.name, path: skill.path }]),
  ] }];
  const history = new Map([[own, turns]]);
  const starts: string[] = [];
  const events = { created() {}, reading() {} };
  const { threads } = author;
  const request: ProbeRpc["request"] = async (method, params) => {
    if (method === "plugin/installed") return ok({ marketplaces: [{ name: "fixture", plugins: [plugin] }], marketplaceLoadErrors: [] });
    if (method === "skills/list") return ok({ data: [{ cwd, skills: [skill], errors: [] }] });
    if (method === "thread/start") {
      starts.push(method);
      threads.reviewer = nativeThread("reviewer", cwd);
      events.created();
      return ok({ cwd, ...threads.reviewer });
    }
    const id = String(params.threadId);
    const thread = threads[id]!.thread;
    if (method === "turn/start") {
      starts.push(method);
      thread.status = active;
      const turn = { id: "review", status: "inProgress" };
      history.set(id, [{ ...turn, items: [user(params.input)] }]);
      return ok({ turn });
    }
    const rows = history.get(id)!;
    if (method === "thread/read") events.reading();
    if (method === "thread/read") return ok({ thread: { ...thread, ...(params.includeTurns ? { turns: rows } : {}) } });
    if (method === "thread/turns/list") {
      const ordered = params.sortDirection === "desc" ? rows.toReversed() : rows;
      return ok({ data: ordered.slice(0, Number(params.limit)), nextCursor: null });
    }
    if (method !== "thread/items/list") throw Error("unexpected request");
    const turn = rows.find(t => t.id === params.turnId)!;
    return ok({ data: turn.items.slice(0, Number(params.limit)).map(item => ({ turnId: turn.id, item })), nextCursor: null });
  };
  const { env, observe, now } = author.deps;
  const host = { cwd, env, observe, now, runner, connect: async () => ({ ok: true, value: { request, close() {} } } as const) };
  const deps = { ...host, assets: assets.value, connectAuthor: host.connect };
  const common = { spec: slug, cwd, legacyProjectDir, revision };
  async function planning(input: PlanningEntry) {
    const result = await runPlanningEntry(input, deps);
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  function reply(question: string, step: "research" | "create" | "invite-review") {
    expect(question).not.toMatch(/reply exactly|Approve (research|create|invite-review)/);
    const exact = step === "research" ? "Start local research" : step === "create" ? "Create it." : "Start independent review.";
    const last = turns.at(-1)!;
    last.items.push(message(question));
    last.status = "completed";
    turns.push({ id: step, status: "inProgress", items: [user(text(exact))] });
  }
  stub(copy);
  copy.write(".claude/agents/integration-architect.md", "Check totals.");
  copy.commitAll("prep");
  reply(await planning({ ...common, action: "prep" }), "research");
  research(copy);
  copy.commitAll("research");
  const files = completePlan("propose").files;
  reply(await planning({ ...common, action: "propose", files }), "create");
  const created = await planning({ ...common, action: "create", files });
  const head = copy.git("rev-parse", "HEAD");
  expect(created).toContain("Created locally at " + head);
  const file = pickupFile(cwd, runner);
  expect(pendingPickup(file)).toBeUndefined();
  const ask = () => requestAuthorReview({ spec: slug, legacyProjectDir, action: "ask" }, host);
  const handoff = () => requestAuthorReview({ spec: slug, legacyProjectDir, action: "handoff" }, host);
  const reviewer = { ...host, env: { CODEX_THREAD_ID: "reviewer" } };
  return { host, reviewer, head, file, reply, turns, threads, history, starts, plugin, ask, handoff, events };
}

export async function checkAuthorReview(repo: TestRepo, copy: WorkingCopy, runner: Runner) {
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const f = await fixture(repo, copy, runner);
  const { ask, handoff, turns, file, starts, history, reviewer } = f;
  expect((await handoff()).ok).toBeFalse();
  const forged = { action: "ask", spec: slug, legacyProjectDir: realpathSync(repo.dir), approved: true, prompts: [] } as const;
  expect((await requestAuthorReview(forged, f.host)).ok).toBeFalse();
  const invitation = await ask();
  if (!invitation.ok) throw Error(invitation.reason);
  expect(invitation.value).toContain("independent local review");
  expect(invitation.value).not.toContain(f.head);
  expect(invitation.value).not.toContain("{");
  expect(pendingPickup(file)).toBeUndefined();
  f.reply(invitation.value, "invite-review");
  const last = turns.at(-1)!;
  const approval = last.items;
  last.items = [user(text("Go ahead later"))];
  expect((await handoff()).ok).toBeFalse();
  last.items = approval;
  f.plugin.enabled = false;
  expect((await handoff()).ok).toBeFalse();
  f.plugin.enabled = true;
  f.threads.busy = nativeThread("busy", f.host.cwd);
  expect((await handoff()).ok).toBeFalse();
  delete f.threads.busy;
  expect(starts).toEqual([]);
  expect(pendingPickup(file)).toBeUndefined();
  const sent = await handoff();
  if (!sent.ok) throw Error(sent.reason);
  expect(sent.value).toContain("Findings and decisions pending");
  const receipt = pendingPickup(file)!;
  expect(receipt).toMatchObject({ mode: "review", outgoing: own, successor: "reviewer", reviewTurn: "review", head: f.head });
  const reconciled = await handoff();
  if (!reconciled.ok) throw Error(reconciled.reason);
  expect(reconciled.value).toContain("Do not relaunch");
  const attempted: Record<string, "sent" | "timeout"> = {};
  const step = { spec: slug, slots: [4, 5], attempted };
  expect((await resumeAuthorReview(step, f.host)).kind).toBe("blocked");
  expect((await resumeAuthorReview(step, reviewer)).kind).toBe("blocked");
  expect(pendingPickup(file)).toEqual(receipt);
  last.status = "completed";
  f.threads[own]!.thread.status = { type: "idle" };
  last.items = [user(text("no"))];
  expect((await resumeAuthorReview(step, reviewer)).kind).toBe("blocked");
  last.items = approval;
  const forgedReview = { ...step, assignments: {}, head: f.head };
  expect((await resumeAuthorReview(forgedReview, reviewer)).kind).toBe("blocked");
  const first = await resumeAuthorReview(step, reviewer);
  if (first.kind !== "delegate") throw Error(first.ok ? first.kind : first.reason);
  expect(first.orientation).toContain("Verified local pickup");
  expect(first.tasks).toHaveLength(4);
  const reservation = pendingPickup(file)!;
  const panel = panelForPickup(reservation, history.get("reviewer")![0]!.items[0]!.content, true);
  function assign(task: Task) {
    const seat = panel.seats.find(s => s.role === task.task_name.replaceAll("_", "-"));
    const id = seat?.delegate?.session.id ?? task.task_name;
    const child = nativeThread(id, f.host.cwd, "reviewer");
    child.thread.forkedFromId = null;
    f.threads[id] = child;
    const final = seat ? panel.rows.get(id)![1]!.item : message("Check rounding.");
    history.set(id, [{ id: "turn-" + id, status: "completed", items: [user(text(task.message)), final] }]);
    attempted[task.task_name] = "sent";
  }
  first.tasks.forEach(assign);
  expect((await resumeAuthorReview(step, reviewer)).kind).toBe("verify-council");
  const council = { questions: ["Round or truncate?"], context: {
    graph: slug, phaseTable: "1 Discounts", ledgerPaths: [], playbooks: "", lessons: "",
  } };
  const next = () => resumeAuthorReview({ ...step, council }, reviewer);
  const decision = await next();
  if (decision.kind !== "decision") throw Error(decision.kind);
  const rows = history.get("reviewer")!;
  rows[0]!.items.push(message(decision.question));
  rows[0]!.status = "completed";
  rows.push({ id: "answer", status: "inProgress", items: [user(text("Round"))] });
  const specialists = await next();
  if (specialists.kind !== "delegate") throw Error(specialists.kind);
  expect(specialists.tasks).toHaveLength(5);
  specialists.tasks.slice(0, 4).forEach(assign);
  attempted.prior_art_reviewer = "sent";
  const partial = await next();
  expect(partial).toMatchObject({ kind: "blocked", reason: expect.stringContaining("prior-art-reviewer (missing)") });
  expect(partial.reports).toHaveLength(8);
  expect(partial.seats.at(-1)).toMatchObject({ role: "prior-art-reviewer", status: "missing" });
  expect(pendingPickup(file)).toEqual(reservation);
  expect(copy.git("rev-parse", "HEAD")).toBe(f.head);
  assign(specialists.tasks.at(-1)!);
  const ready = await next();
  expect(ready.kind).toBe("synthesize");
  expect(ready.rows).toEqual(["answered | Round or truncate? | Round"]);
  const questions = ["integration-architect — Keep separate or combine?"];
  const synthesis = await resumeAuthorReview({ ...step, council, synthesis: { questions } }, reviewer);
  if (synthesis.kind !== "decision") throw Error(synthesis.kind);
  rows[1]!.items.push(message(synthesis.question));
  rows[1]!.status = "completed";
  rows.push({ id: "choice", status: "inProgress", items: [user(text("Keep separate"))] });
  const textWithDecision = panel.record.text.replace("- none", "- " + ready.rows[0] + "\n- answered | " + questions[0] + " | Keep separate");
  const commit = { ...panel.record, text: textWithDecision.replace("Partial coverage.", "Five specialists reported.") };
  const done = await resumeAuthorReview({ ...step, council, synthesis: { questions, commit } }, reviewer);
  if (!done.ok) throw Error(done.reason);
  expect(done.value).toBe(copy.git("rev-parse", "HEAD"));
  expect(copy.git("diff", "--name-only", f.head)).toBe(dir + "/" + commit.path);
  expect(pendingPickup(file)).toBeUndefined();
  expect((await next()).kind).toBe("blocked");
  expect(starts).toEqual(["thread/start", "turn/start"]);
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(copy.git("status", "--porcelain")).toBe("");
}

export async function changedInvitation(repo: TestRepo, copy: WorkingCopy, runner: Runner, change: "withdrawal" | "replacement") {
  const f = await fixture(repo, copy, runner);
  const invitation = await f.ask();
  if (!invitation.ok) throw Error(invitation.reason);
  f.reply(invitation.value, "invite-review");
  if (change === "withdrawal") {
    f.events.created = () => { f.turns.at(-1)!.items = [user(text("Stop"))]; };
  } else {
    f.events.reading = () => {
      const receipt = pendingPickup(f.file);
      if (receipt?.successor === "reviewer" && receipt.reviewTurn === undefined)
        recordPickup(f.file, { ...receipt, successor: "replacement" });
    };
  }
  expect((await f.handoff()).ok).toBeFalse();
  expect(f.starts).toEqual(["thread/start"]);
  const reserved = pendingPickup(f.file);
  const successor = change === "replacement" ? "replacement" : "reviewer";
  expect(reserved).toMatchObject({ mode: "review", outgoing: own, successor, head: f.head });
  expect((await f.handoff()).ok).toBeFalse();
  expect(pendingPickup(f.file)).toEqual(reserved);
  expect(f.starts).toEqual(["thread/start"]);
  expect(copy.git("rev-parse", "HEAD")).toBe(f.head);
  expect(copy.git("status", "--porcelain")).toBe("");
}
