import { expect } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { livePackage, serve } from "./planning-package";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import { completePlan } from "./planning-complete";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
export { livePackage };
import { brief, dir, own, quote, research, slug } from "./planning-fixture";
import type { LiveStep } from "./planning-live";

type Turn = { id: string; status: "completed" | "inProgress"; items: Record<string, unknown>[] };

export const capture = {
  action: "idea", request: "idea " + quote, title: "Cart totals", keywords: "cart", paths: ["src/cart.ts"],
} satisfies LiveStep;

export function planningSession(repo: TestRepo, pilot: WorkingCopy) {
  const pkg = livePackage(repo, pilot);
  const { home, root, cwd, socketPath, skill, invoke: fixture } = pkg;
  const tests = join(root, "skills/spec/tools/tests");
  const saved = join(home, "fixture-only");
  renameSync(tests, saved);
  let actor = own;
  const invoke = (step: object, options?: Parameters<typeof fixture>[1]) =>
    fixture(step, { ...options, script: "planning-request", env: { CODEX_THREAD_ID: actor, ...options?.env } });
  const turns: Turn[] = [];
  function next(text: string, question?: string) {
    const prior = turns.at(-1);
    if (prior) {
      prior.status = "completed";
      if (question) prior.items.push({ id: "answer-" + prior.id, type: "agentMessage", phase: "final_answer", text: question });
    }
    const id = "turn-" + turns.length;
    const selected = { type: "skill", name: skill.name, path: skill.path };
    const content = [{ type: "text", text }, ...(!question ? [selected] : [])];
    const message = { id: "user-" + id, type: "userMessage", content };
    turns.push({ id, status: "inProgress", items: [message] });
    return message;
  }
  const thread = { ...nativeThread(own, cwd).thread, threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } };
  const sessions = serve(socketPath, join(home, ".codex"), (method, params) => {
    if (method === "thread/loaded/list") return { data: [actor], nextCursor: null };
    if (params.threadId !== actor) return;
    if (method === "thread/read") return { thread: { ...thread, id: actor, turns: params.includeTurns ? turns : [] } };
    if (method === "thread/turns/list" && params.sortDirection === "desc")
      return { data: turns.toReversed().slice(0, Number(params.limit)), nextCursor: null };
    if (method === "thread/items/list" && params.sortDirection === "asc") {
      const turn = turns.find(t => t.id === params.turnId)!;
      return { data: turn.items.map(item => ({ turnId: turn.id, item })), nextCursor: null };
    }
  });
  async function pending(step: LiveStep) {
    const result = step.action === "ask" || step.action === "confirm" ? await fixture(step) : await invoke(step);
    expect(result.code, result.error).toBe(0);
    expect(result.out).not.toBeEmpty();
    return result.out;
  }
  const head = () => pilot.git("rev-parse", "HEAD");
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  function answer(question: string, action: "research" | "create" | "invite-review") {
    expect(question).not.toMatch(/reply exactly|Approve (research|create|invite-review)/);
    const reply = action === "research" ? "Start local research" : action === "create" ? "Create it." : "Start independent review.";
    return next(reply, question);
  }
  function restart(id: string) {
    actor = id;
    turns.length = 0;
  }
  return { pkg, sessions, invoke, pending, next, answer, restart, head, refs, turns,
    setActor(id: string) { actor = id; },
    restoreTests() { renameSync(saved, tests); },
  };
}

export async function planningLive(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  const source = repo.git("rev-parse", "HEAD");
  const other = ideaPaths("cart-colors").open;
  pilot.write(other, "---\ntitle: Cart colors\n---\nChange the checkout colors.\n");
  pilot.write("docs/specs/shipping/CLAUDE.md", "---\nstatus: active\n---\n# Shipping\n");
  pilot.write("docs/specs/shipping/progress.md", "- [ ] Phase 1 — Shipping → `phases/phase-1.md`\n");
  pilot.write("docs/specs/shipping/code-map.md", "| `src/cart.ts` | Estimate shipping |\n");
  pilot.commitAll("Existing backlog and overlapping shipping work");
  const { pkg, sessions, invoke, pending, next, answer, head, refs, turns, setActor, restoreTests } = planningSession(repo, pilot);
  const { cwd, installer, socketPath, plugin, catalog, invoke: fixture } = pkg;
  const before = refs();
  const start = head();
  try {
    const idea = capture;
    next(idea.request);
    expect((await invoke({ action: "idea", title: idea.title })).code).toBe(1);
    for (const bad of [{ ...idea, decisions: [] }, { ...idea, author: own }, { action: "handoff" }, { action: "review" },
      { action: "ask" }, { action: "confirm" }, { action: "publish" }]) {
      expect((await invoke(bad)).code).toBe(1);
    }
    expect((await invoke(idea, { pin: "sha256:" + "0".repeat(64) })).code).toBe(1);
    expect((await invoke(idea, { env: { CODEX_HOME: installer } })).code).toBe(1);
    expect((await invoke(idea, { endpoint: socketPath })).code).toBe(1);
    expect(sessions.methods.size + catalog.methods.size).toBe(0);
    expect((await invoke(idea, { env: { CODEX_THREAD_ID: "different" } })).code).toBe(1);
    plugin.enabled = false;
    expect((await invoke(idea)).code).toBe(1);
    plugin.enabled = true;
    expect(head()).toBe(start);
    const first = await pending(idea);
    expect(first).toContain("Cart colors");
    expect(first).toContain("shipping (open): src/cart.ts");
    expect(first).toContain("locally at " + head());
    expect(turns).toHaveLength(1);
    expect((await invoke({ ...idea, stage: "reply" })).code).toBe(1);
    expect((await invoke({ ...idea, paths: ["src/other.ts"] })).code).toBe(1);
    expect((await invoke({ action: "research" })).code).toBe(1);
    expect(pilot.git("diff", "--name-only", start)).toBe(ideaPaths(slug).open);
    const captured = head();
    next("prep " + slug);
    setActor("other-root");
    expect((await invoke({ action: "prep", brief })).code).toBe(1);
    setActor(own);
    const replyTurn = turns[0]!;
    const id = replyTurn.id;
    replyTurn.id = "different-approval";
    expect((await invoke({ action: "prep", brief })).code).toBe(1);
    replyTurn.id = id;
    const branch = pilot.git("branch", "--show-current");
    pilot.git("switch", "-q", "-c", "same-head");
    expect((await invoke({ action: "prep", brief })).code).toBe(1);
    pilot.git("switch", "-q", branch);
    expect(head()).toBe(captured);
    const question = await pending({ action: "prep", brief });
    expect(question).toContain("Brief for " + slug);
    expect(question).toContain(quote);
    expect(pilot.git("show", "HEAD:docs/specs/_backlog/_closed/" + slug + ".md")).toContain(quote);
    expect((await invoke({ action: "research", approved: true })).code).toBe(1);
    expect((await invoke({ action: "research" })).code).toBe(1);
    const researchMessage = answer(question, "research");
    const researchReply = researchMessage.content;
    researchMessage.content = [{ type: "text", text: "Wait" }];
    expect((await invoke({ action: "research" })).code).toBe(1);
    researchMessage.content = researchReply;
    const confirmed = await pending({ action: "research" });
    expect(confirmed).toContain("research only");
    expect(confirmed).toContain(dir + "/research/");
    expect(confirmed).toContain("propose");
    research(pilot);
    pilot.commitAll("Record both research lenses");
    const base = head();
    const create = completePlan("create");
    const { files } = create;
    expect((await invoke(create)).code).toBe(1);
    const design = await pending(completePlan("propose"));
    expect(design).toContain("Gate: owner approval");
    const message = answer(design, "create");
    const exact = message.content;
    message.content = [{ type: "text", text: "Looks good, but wait" }];
    expect((await invoke(create)).code).toBe(1);
    message.content = exact;
    const changed = files.map(file => file.path === "design.md" ? { ...file, text: file.text + "Added later" } : file);
    expect((await invoke({ ...create, files: changed })).code).toBe(1);
    expect(head()).toBe(base);
    expect((await invoke({ ...create, author: own })).code).toBe(1);
    expect((await invoke({ action: "research" })).code).toBe(1);
    const created = await pending(create);
    expect(created).toContain("Created locally at " + head());
    expect(created).toContain("Independent review and publication pending");
    expect(created).toContain("Stop");
    expect(pilot.git("rev-parse", "HEAD^")).toBe(base);
    const planHead = head();
    expect((await invoke({ action: "ask" })).code).toBe(1);
    restoreTests();
    const invitation = await pending({ action: "ask" });
    expect(invitation).toContain("A fresh reviewer");
    const confirm = { action: "confirm" } satisfies LiveStep;
    expect((await fixture(confirm)).code).toBe(1);
    const reviewMessage = answer(invitation, "invite-review");
    const reviewReply = reviewMessage.content;
    reviewMessage.content = exact;
    expect((await fixture(confirm)).code).toBe(1);
    reviewMessage.content = reviewReply;
    expect(await pending(confirm)).toContain("Independent review requested but not launched. No publication.");
    expect(head()).toBe(planHead);
    expect(existsSync(join(cwd, ".git/spec-driven-pickup.json"))).toBeFalse();
    expect(pilot.git("diff", "--name-only", start, "--", other, "docs/specs/shipping")).toBe("");
    expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toContain(quote);
    expect(pilot.git("show", "HEAD:" + dir + "/phases/phase-2-post.md")).toContain("gate: outward");
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "thread/items/list"]));
    expect(catalog.methods).toEqual(new Set(["plugin/installed", "skills/list"]));
    expect(existsSync(join(cwd, ".git/spec-board"))).toBeFalse();
    expect(refs()).toBe(before);
    expect(repo.git("rev-parse", "HEAD")).toBe(source);
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
  } finally {
    sessions.stop();
    catalog.stop();
  }
}
