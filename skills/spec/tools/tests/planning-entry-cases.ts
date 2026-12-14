import { expect } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { AuthorDeps } from "../runtime/codex/author-bridge";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runPlanningEntry, type PlanningEntry } from "../runtime/codex/planning-entry";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { planningAuthor } from "./codex-planning-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { captureFixture } from "./idea-promotion-fixture";
import { brief, dir, quote, research, slug, stub } from "./planning-fixture";

function authorRpc(native: ReturnType<typeof planningAuthor>, version: string) {
  const { cwd, root } = native.scope;
  const plugin = { id: "spec-driven@local", name: "spec-driven", enabled: true, installed: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skills = ["spec", "spec-idea", "spec-prep", "spec-review"].map(name => ({
    name: "spec-driven:" + name, enabled: true, pluginId: plugin.id, path: join(root, "skills", name, "SKILL.md"),
  }));
  const selections = new Map<string, number>();
  const calls: string[] = [];
  const history: { nextCursor: string | null; onTurns?: () => void } = { nextCursor: null };
  const items = (id: string) => {
    const skill = skills[selections.get(id) ?? -1];
    const text = { type: "text", text: native.messages.get(id) };
    const content = skill ? [text, { type: "skill", name: skill.name, path: skill.path }] : [text];
    const user = { type: "userMessage", id: "user-" + id, content };
    const final = { type: "agentMessage", id: "final-" + id, phase: "final_answer", text: native.questions.get(id) };
    return native.questions.has(id) ? [user, final] : [user];
  };
  const request: ProbeRpc["request"] = async (method, params) => {
    calls.push(method);
    if (method === "plugin/installed") return { ok: true, value: { marketplaces: [{ name: "local", plugins: [plugin] }], marketplaceLoadErrors: [] } };
    if (method === "skills/list") return { ok: true, value: { data: [{ cwd, skills, errors: [] }] } };
    if (method === "thread/turns/list") {
      history.onTurns?.();
      return { ok: true, value: { data: native.turns.slice(0, Number(params.limit)), nextCursor: history.nextCursor } };
    }
    if (method === "thread/read" && params.includeTurns) {
      const turns = native.turns.toReversed().map(turn => ({ ...turn, items: items(turn.id) }));
      return { ok: true, value: { thread: { ...native.author.thread, turns } } };
    }
    if (method === "thread/items/list") {
      const turnId = String(params.turnId);
      return { ok: true, value: { data: items(turnId).map(item => ({ item, turnId })), nextCursor: null } };
    }
    return native.request(method, params);
  };
  return { request, selections, calls, plugin, history };
}

export function authorFixture(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const cwd = realpathSync(pilot.dir);
  const legacyProjectDir = realpathSync(repo.dir);
  const native = planningAuthor(cwd, legacyProjectDir);
  const { root } = native.scope;
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const { revision } = assets.value;
  const { request, selections, calls, plugin, history } = authorRpc(native, assets.value.version);
  const { env, now, observe } = native.deps;
  const deps: AuthorDeps = { runner, assets: assets.value, now, observe, env, connectAuthor: async () => ({
    ok: true, value: { request, close() {} },
  }) };
  const common = { cwd, legacyProjectDir, revision, spec: slug };
  const run = (input: PlanningEntry) => runPlanningEntry(input, deps);
  async function output(input: PlanningEntry) {
    const result = await run(input);
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  function next(id: string, text: string, question?: string) {
    const previous = native.turns[0]!;
    if (question) native.questions.set(previous.id, question);
    previous.status = "completed";
    native.turns.unshift({ id, status: "inProgress" });
    native.messages.set(id, text);
  }
  function reply(step: "research" | "create", question: string) {
    expect(question).not.toMatch(/reply exactly|Approve (research|create|invite-review)/);
    const exact = step === "research" ? "Start local research" : step === "create" ? "Create it." : "Start independent review.";
    next(step, exact, question);
  }
  return { native, deps, common, selections, calls, plugin, output, run, next, reply, history };
}

export async function withCapturedAuthor(repo: TestRepo, pilot: WorkingCopy, runner: Runner,
  check: (author: ReturnType<typeof authorFixture>) => Promise<void>) {
  const author = authorFixture(repo, pilot, runner);
  const { native, common, selections, deps, next } = author;
  const capture = captureFixture(repo, pilot, { ...native.scope, revision: common.revision });
  try {
    const observe = deps.observe;
    deps.observe = async input => ({ ...await observe(input), endpoint: capture.endpoint });
    selections.set("initial", 1);
    native.messages.set("initial", quote);
    next("approved", "Fixture approval");
    next("promote", slug);
    selections.set("promote", 2);
    await check(author);
  } finally { capture.close(); }
}

export async function planningEntryCycle(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  await withCapturedAuthor(repo, pilot, runner, async author => {
    const { common, run, output, reply, calls } = author;
    const backlog = "docs/specs/_backlog/";
    expect(pilot.git("show", "HEAD:" + backlog + slug + ".md")).toContain(quote);
    const confirm = await output({ ...common, action: "prep", brief });
    expect(confirm).toContain("Brief for " + slug);
    expect(confirm).toContain(quote);
    expect(pilot.git("show", "HEAD:" + backlog + "_closed/" + slug + ".md")).toContain("promoted → " + dir + "/");
    expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toContain(quote);
    expect((await run({ ...common, action: "research" })).ok).toBe(false);
    reply("research", confirm);
    expect(await output({ ...common, action: "research" })).toContain("research only");
    await approvedCreation(pilot, author);
    expect(calls.filter(method => method.endsWith("/start"))).toEqual([]);
  });
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
}

async function approvedCreation(pilot: WorkingCopy, author: ReturnType<typeof authorFixture>) {
  const { common, run, output, reply, native, selections, plugin } = author;
  const head = () => pilot.git("rev-parse", "HEAD");
  const progress = join(pilot.dir, dir, "progress.md");
  const files = completePlan("propose").files;
  const proposal = { ...common, action: "propose", files } as const;
  expect((await run(proposal)).ok).toBe(false);
  research(pilot);
  pilot.commitAll("Author commits implementation and craft findings");
  const recon = head();
  const question = await output(proposal);
  expect(question).toContain("Gate: owner approval");
  expect(existsSync(progress)).toBe(false);
  reply("create", question);
  const create = { ...common, action: "create", files } as const;
  const forged = { ...create, decisions: [], fromPrep: native.scope.author.id };
  expect((await run(forged)).ok).toBe(false);
  selections.set("create", 2);
  expect((await run(create)).ok).toBe(false);
  selections.delete("create");
  plugin.enabled = false;
  expect((await run(create)).ok).toBe(false);
  plugin.enabled = true;
  const changed = files.map(file => file.path === "design.md" ? { ...file, text: "Extra unapproved scope" } : file);
  expect((await run({ ...create, files: changed })).ok).toBe(false);
  expect(head()).toBe(recon);
  expect(existsSync(progress)).toBe(false);
  const report = await output(create);
  expect(report).toContain("Created locally at " + head());
  expect(report).toContain("review and publication pending");
  expect(pilot.git("rev-parse", "HEAD^")).toBe(recon);
  expect(pilot.git("show", "HEAD:" + dir + "/phases/phase-2-post.md")).toContain("gate: outward");
  expect((await run(create)).ok).toBe(false);
  expect(pilot.git("status", "--porcelain")).toBe("");
  expect(existsSync(join(pilot.dir, ".git/spec-board"))).toBe(false);
}

export async function latePlanningChange(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  let withdraw = () => {};
  const host = authorFixture(repo, pilot, {
    run(argv, options) {
      const result = runner.run(argv, options);
      if (argv.includes("read-tree") && argv.includes("-u") && !result.code) withdraw();
      return result;
    },
  });
  const { native, common, selections, output, run, reply } = host;
  pilot.write(dir + "/product-brief.md", brief);
  research(pilot);
  pilot.commitAll("resumed findings");
  const base = pilot.git("rev-parse", "HEAD");
  native.messages.set("initial", "prep " + slug);
  selections.set("initial", 0);
  reply("research", await output({ ...common, action: "prep" }));
  const files = completePlan("propose").files;
  reply("create", await output({ ...common, action: "propose", files }));
  withdraw = () => { native.messages.set("create", "Stop"); };
  expect(await run({ ...common, action: "create", files })).toMatchObject({
    ok: false, reason: expect.stringContaining("Inspect staged local files"),
  });
  expect(pilot.git("rev-parse", "HEAD")).toBe(base);
  expect(pilot.git("diff", "--cached", "--name-only")).toContain(dir + "/progress.md");
  expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toBe(brief.trim());
}

export async function resumePlanningEntry(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { native, common, selections, output, run, next } = authorFixture(repo, pilot, runner);
  stub(pilot);
  pilot.commitAll("prep only");
  const before = pilot.git("rev-parse", "HEAD");
  const request = { ...common, action: "prep" } as const;
  native.messages.set("initial", "prep " + slug);
  expect((await run(request)).ok).toBe(false);
  selections.set("initial", 3);
  expect((await run(request)).ok).toBe(false);
  selections.set("initial", 0);
  expect((await run({ ...request, brief: "Replace the existing brief" })).ok).toBe(false);
  const question = await output(request);
  expect(question).toContain(brief);
  next("different", "Continue, but stop before research", question);
  expect((await run({ ...common, action: "research" })).ok).toBe(false);
  expect(pilot.git("rev-parse", "HEAD")).toBe(before);
  expect(pilot.git("status", "--porcelain")).toBe("");
}
