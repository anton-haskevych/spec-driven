import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { brief, dir, own, quote, research, slug, stub } from "./planning-fixture";
import type { LiveStep } from "./planning-live";
import { livePackage, planningSession } from "./planning-live-cases";

type Turn = { id: string; status: "completed" | "inProgress"; items: Record<string, unknown>[] };

const parent = "docs/specs/checkout";
const waiting = parent + "/phases/phase-1.md";
const inherited = dir + "/research/2026-12-11-wave-0-discounts.md";
const relation = "related:\n  - checkout: Wait for the pricing calculation.\n";
const seed = dir + "/seed.md";

function publishSeed(repo: TestRepo, pilot: WorkingCopy, status: "prep" | "active" = "prep") {
  repo.write(parent + "/CLAUDE.md", "---\nstatus: active\n---\n# Checkout\n");
  repo.write(parent + "/progress.md", "- [ ] Phase 1 — Checkout → `phases/phase-1.md`\n");
  repo.write(waiting, "---\nneeds: [" + slug + "]\n---\n## Deliverables\n- [ ] Show the total\n");
  repo.write(dir + "/CLAUDE.md", "---\nstatus: " + status + "\npriority: p1\n" + relation
    + "---\n# Cart totals\nSeeded from checkout: see seed.md. /spec prep " + slug + " continues.\n");
  repo.write(seed, "---\nfrom: checkout\nfrom-session: different-parent\n---\n# Cart totals\n> " + quote + "\n");
  repo.write(inherited, "---\nlens: inherited\nwave: 0\nfrom: checkout\n---\nOriginal discounts in src/cart.ts:1\n");
  repo.commitAll("Seed the cart task and attach the checkout dependency");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
}

function prepSession(repo: TestRepo, pilot: WorkingCopy, alias = false) {
  const { home, cwd, socketPath, skill, prepSkill, catalog, invoke, serve } = livePackage(repo, pilot);
  const role = alias ? prepSkill : skill;
  const thread = { ...nativeThread(own, cwd).thread, threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } };
  const prompt = { type: "text", text: alias ? slug : "prep " + slug };
  const selected = { type: "skill", name: role.name, path: role.path };
  const first = { id: "entry", type: "userMessage", content: [prompt, selected] };
  const turns: Turn[] = [{ id: "prep", status: "inProgress", items: [first] }];
  const loaded = new Set([own]);
  const page: { cursor: string | null } = { cursor: null };
  const sessions = serve(socketPath, join(home, ".codex"), (method, params) => {
    if (method === "thread/loaded/list") return { data: [...loaded], nextCursor: null };
    if (method === "thread/read" && params.threadId === "other-prep") return nativeThread("other-prep", cwd);
    if (params.threadId !== own) return;
    if (method === "thread/read") return { thread: { ...thread, turns: params.includeTurns ? turns : [] } };
    if (method === "thread/turns/list") return { data: turns.toReversed().slice(0, Number(params.limit)), nextCursor: page.cursor };
    if (method === "thread/items/list") {
      const turn = turns.find(t => t.id === params.turnId)!;
      return { data: turn.items.map(item => ({ turnId: turn.id, item })), nextCursor: null };
    }
  });
  function approve(step: "research" | "create" | "invite-review", question: string) {
    expect(question).not.toMatch(/reply exactly|Approve (research|create|invite-review)/);
    const text = step === "research" ? "Start local research" : step === "create" ? "Create it." : "Start independent review.";
    const previous = turns.at(-1)!;
    previous.items.push({ id: "question-" + step, type: "agentMessage", phase: "final_answer", text: question });
    previous.status = "completed";
    const reply = { type: "text", text };
    turns.push({ id: step, status: "inProgress", items: [
      { id: "user-" + step, type: "userMessage", content: [reply] },
    ] });
    return reply;
  }
  const run = async (step: LiveStep) => {
    const result = await invoke(step);
    expect(result.code, result.error).toBe(0);
    return result.out;
  };
  return { turns, selected, prompt, page, loaded, sessions, cwd, catalog, run, invoke, approve };
}

function planFiles(seeded: boolean) {
  const draft = completePlan("propose").files;
  return draft.map(file => seeded && file.path === "CLAUDE.md"
    ? { ...file, text: file.text.replace("status: draft\n", "status: draft\n" + relation) } : file);
}

function expectSpinOff(text: string) {
  for (const value of [seed, quote, "Wait for the pricing calculation.", inherited,
    "Original discounts in src/cart.ts:1", waiting, 'needs ["cart-totals"]']) expect(text).toContain(value);
  expect(text).not.toContain("different-parent");
  expect(text).not.toMatch(/Source check|reply exactly/);
}

export async function seededAuthor(repo: TestRepo, pilot: WorkingCopy) {
  publishSeed(repo, pilot);
  const { turns, prompt, page, sessions, cwd, catalog, run, invoke, approve, loaded } = prepSession(repo, pilot);
  const head = () => pilot.git("rev-parse", "HEAD");
  const refs = () => repo.git("ls-remote", "origin");
  const origin = refs();
  const start = head();
  const prep = { action: "prep", brief } as const;
  try {
    turns.unshift({ id: "parent", status: "completed", items: [] });
    expect((await invoke(prep)).code).toBe(1);
    turns.shift();
    expect(head()).toBe(start);
    loaded.add("other-prep");
    expect((await invoke({ action: "prep" })).error).toContain("another native session occupies");
    loaded.delete("other-prep");
    const orientation = await run({ action: "prep" });
    expectSpinOff(orientation);
    expect(orientation).toContain(cwd);
    expect(orientation).toContain("Stop for approval");
    expect(orientation).not.toContain("Approve research");
    expect(await run({ action: "prep" })).toBe(orientation);
    expect(head()).toBe(start);
    expect(existsSync(join(cwd, dir, "product-brief.md"))).toBeFalse();
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(refs()).toBe(origin);
    const question = await run(prep);
    expectSpinOff(question);
    expect(question).not.toContain("Source check");
    expect(question).toContain(start);
    expect(question).toContain("checkout");
    expect(question).toContain("seed.md");
    expect(question).toContain("2026-12-11-wave-0-discounts.md");
    expect(question).toContain("phase-1.md");
    expect(pilot.git("diff", "--name-only", start, "HEAD")).toBe(dir + "/product-brief.md");
    expect((await invoke(prep)).code).toBe(1);
    expect((await invoke({ action: "research" })).code).toBe(1);
    approve("research", question);
    expect(await run({ action: "research" })).toContain("research only");
    const files = planFiles(true);
    const proposal = { action: "propose", files } as const;
    expect((await invoke(proposal)).code).toBe(1);
    research(pilot);
    pilot.commitAll("Fresh implementation and craft research");
    const branch = pilot.git("branch", "--show-current");
    for (const path of [inherited, seed, waiting, "unrelated.ts"]) {
      pilot.git("switch", "-q", "-c", "drift-" + path.split("/").at(-1));
      pilot.write(path, "Changed during research\n");
      pilot.commitAll("Unapproved change after research");
      expect((await invoke(proposal)).code, path).toBe(1);
      pilot.git("switch", "-q", branch);
    }
    expect((await invoke({ ...proposal, files: planFiles(false) })).code).toBe(1);
    page.cursor = "older-turn";
    expect((await invoke(proposal)).code).toBe(1);
    page.cursor = null;
    const design = await run(proposal);
    const recon = head();
    approve("create", design);
    const create = { ...proposal, action: "create" } as const;
    repo.write(waiting, "---\nneeds: []\n---\n");
    expect((await invoke(create)).code).toBe(1);
    repo.write(waiting, repo.git("show", "HEAD:" + waiting) + "\n");
    prompt.text = "prep another-spec";
    expect((await invoke(create)).code).toBe(1);
    prompt.text = "prep " + slug;
    expect((await invoke(create, { env: { CODEX_THREAD_ID: "another-author" } })).code).toBe(1);
    expect(head()).toBe(recon);
    expect(await run(create)).toContain("Independent review and publication pending");
    expect(await run({ action: "ask" })).toContain("independent local review");
    expect(pilot.git("show", "HEAD:" + dir + "/CLAUDE.md")).toContain(relation);
    for (const path of [waiting, inherited, seed]) expect(pilot.git("show", "HEAD:" + path)).toBe(repo.git("show", start + ":" + path));
    expect(pilot.git("show", "HEAD:" + seed)).toContain(quote);
    expect(repo.git("rev-parse", "HEAD")).toBe(start);
    expect(refs()).toBe(origin);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".git/spec-board"))).toBeFalse();
    expect([...sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally {
    sessions.stop();
    catalog.stop();
  }
}

export async function revisedSpinOff(repo: TestRepo, pilot: WorkingCopy) {
  repo.write(".claude/taxonomy.md", "## status\n- `active`\n- `done`\n## area\n- `shop`\n");
  publishSeed(repo, pilot, "active");
  repo.write(dir + "/product-brief.md", brief);
  research(repo);
  repo.commitAll("Save the brief and both lenses alongside inherited evidence");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  const { pkg, sessions, next, answer, pending, invoke, restart, head, refs } = planningSession(repo, pilot);
  const prep = { action: "prep" } as const;
  const recon = { action: "research" } as const;
  const files = planFiles(true).map(file => ({ ...file, text: file.text.replace("status: draft", "status: active") }));
  const start = head();
  try {
    next("prep " + slug);
    const question = await pending(prep);
    expectSpinOff(question);
    expect(question).toContain(brief);
    answer(question, "research");
    expect(await pending(recon)).toContain("No new research commit is required");
    const first = await pending({ action: "propose", files });
    const old = answer(first, "create");
    expect(head()).toBe(start);

    repo.write(waiting, repo.git("show", "HEAD:" + waiting).replace("needs:", "needs-deployed:") + "\n");
    repo.commitAll("Checkout now waits for deployment");
    repo.git("push", "-q", "origin", "main");
    pilot.git("pull", "--ff-only", "origin", "main");
    const saved = head();
    const before = refs();
    expect((await invoke({ action: "create", files })).code).toBe(1);
    expect(head()).toBe(saved);
    expect(pilot.git("status", "--porcelain")).toBe("");

    restart("revising-author");
    next("prep " + slug);
    const updated = await pending(prep);
    expect(updated).toContain('needs-deployed ["cart-totals"]');
    expect(updated).toContain("Original discounts in src/cart.ts:1");
    expect(updated).toContain("Brief for " + slug);
    answer(updated, "research");
    const guidance = await pending(recon);
    expect(guidance).toContain("No new research commit is required");
    expect(guidance).toContain("status: active");
    expect(guidance).toContain("unchecked Gate:");
    const revised = files.map(file => file.path === "design.md" ? { ...file, text: "# Checkout waits for deployment\n" } : file);
    const proposal = { action: "propose", files: revised } as const;
    const create = { action: "create", files: revised } as const;
    for (const [from, to] of [["area: [shop]", "area: [other]"], ["- [ ] Gate:", "- [x] Gate:"]] as const) {
      const invalid = revised.map(file => ({ ...file, text: file.text.replace(from, to) }));
      expect((await invoke({ ...proposal, files: invalid })).code).toBe(1);
    }
    const design = await pending(proposal);
    expect(design).toContain("Checkout waits for deployment");
    expect(await pending(proposal)).toBe(design);
    expect((await invoke(create)).code).toBe(1);
    const reply = answer(design, "create");
    const exact = reply.content;
    reply.content = [...old.content, { type: "text", text: "stop" }];
    expect((await invoke(create)).code).toBe(1);
    reply.content = exact;
    expect((await invoke({ action: "create", files })).code).toBe(1);
    expect(head()).toBe(saved);
    expect(await pending(create)).toContain("Created locally at " + head());
    const created = head();
    expect(pilot.git("show", "HEAD:" + dir + "/CLAUDE.md")).toContain("status: active");
    expect(pilot.git("show", "HEAD:" + dir + "/phases/phase-2-post.md")).toContain("- [ ] Gate: owner approval");
    expect(pilot.git("rev-parse", "HEAD^")).toBe(saved);
    expect(pilot.git("diff", "--name-only", saved, created).split("\n").sort()).toEqual(revised.map(f => dir + "/" + f.path).sort());
    expect((await invoke(create)).code).toBe(1);
    restart("another-author");
    next("prep " + slug);
    expect((await invoke(prep)).error).toContain("already exists");
    expect(head()).toBe(created);
    expect(repo.git("rev-parse", "HEAD")).toBe(saved);
    expect(refs()).toBe(before);
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "thread/items/list"]));
  } finally {
    sessions.stop();
    pkg.catalog.stop();
  }
}

export async function changedPublishedSeed(repo: TestRepo, pilot: WorkingCopy) {
  publishSeed(repo, pilot);
  const publish = () => {
    repo.commitAll("Separate author publishes new spin-off evidence");
    repo.git("push", "-q", "origin", "main");
    pilot.git("pull", "--ff-only", "origin", "main");
  };
  repo.write(dir + "/product-brief.md", brief);
  publish();
  const { sessions, catalog, run, invoke, approve } = prepSession(repo, pilot);
  try {
    const initial = await run({ action: "prep" });
    expectSpinOff(initial);
    const text = (path: string) => repo.git("show", "HEAD:" + path);
    const approvedBlob = pilot.git("rev-parse", "HEAD:" + dir + "/product-brief.md");
    repo.write(seed, text(seed).replace("different-parent", "replacement-author") + "\n");
    publish();
    const reissued = await run({ action: "prep" });
    expectSpinOff(reissued);
    expect(reissued).not.toContain("replacement-author");
    expect(reissued).not.toMatch(/Source check|reply exactly/);
    repo.write(seed, text(seed) + "\nAlso apply discounts consistently.\n");
    publish();
    const updated = await run({ action: "prep" });
    expect(updated).toContain("Also apply discounts consistently.");
    expect(updated).not.toBe(reissued);
    repo.write(waiting, text(waiting).replace("needs:", "needs-deployed:") + "\n");
    publish();
    const question = await run({ action: "prep" });
    expect(question).toContain('needs-deployed ["cart-totals"]');
    expect(question).not.toBe(updated);
    approve("research", question);
    repo.write(inherited, repo.git("show", "HEAD:" + inherited) + "\nCorrected pricing evidence in src/cart.ts:8\n");
    publish();
    const refs = repo.git("ls-remote", "origin");
    expect(pilot.git("rev-parse", "HEAD:" + dir + "/product-brief.md")).toBe(approvedBlob);
    expect((await invoke({ action: "research" })).code).toBe(1);
    expect(repo.git("ls-remote", "origin")).toBe(refs);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect([...sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally {
    sessions.stop();
    catalog.stop();
  }
}

export async function resumedAuthor(repo: TestRepo, pilot: WorkingCopy, seeded: boolean) {
  if (seeded) {
    publishSeed(repo, pilot);
    repo.write(dir + "/product-brief.md", brief);
  } else stub(repo);
  research(repo);
  repo.commitAll("Previous author saved the brief and both research lenses");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  const head = () => pilot.git("rev-parse", "HEAD");
  const start = head();
  const refs = repo.git("ls-remote", "origin");
  const { selected, loaded, sessions, cwd, catalog, run, invoke, approve } = prepSession(repo, pilot, true);
  const files = planFiles(seeded);
  const proposal = { action: "propose", files } as const;
  const create = { action: "create", files } as const;
  const handoff = () => invoke({ action: "handoff" }, { script: "review-live" });
  try {
    selected.name = "spec-driven:spec-create";
    expect((await invoke({ action: "prep" })).code).toBe(1);
    selected.name = "spec-driven:spec-prep";
    expect((await invoke({ action: "prep", brief: "Overwrite" })).code).toBe(1);
    const question = await run({ action: "prep" });
    expect(question).toContain(brief);
    if (seeded) expectSpinOff(question);
    else expect(question).not.toContain("Spin-off from");
    expect((await invoke(proposal)).code).toBe(1);
    const researchReply = approve("research", question);
    const exact = researchReply.text;
    researchReply.text += " but wait";
    expect((await invoke(proposal)).code).toBe(1);
    researchReply.text = exact;
    expect(await run({ action: "research" })).toContain("research only");
    const branch = pilot.git("branch", "--show-current");
    pilot.git("switch", "-q", "-c", "replacement");
    pilot.write(dir + "/research/2026-12-11-craft-cart.md", "---\nlens: craft\n---\nChanged findings\n");
    pilot.commitAll("Replace prior research");
    expect((await invoke(proposal)).code).toBe(1);
    pilot.git("switch", "-q", branch);
    const design = await run(proposal);
    expect(design).toContain("Gate: owner approval");
    expect((await invoke(create)).code).toBe(1);
    const reply = approve("create", design);
    const approval = reply.text;
    reply.text = "Go ahead, but wait";
    expect((await invoke(create)).code).toBe(1);
    reply.text = approval;
    loaded.add("other-prep");
    expect((await invoke(create)).error).toContain("another native session occupies");
    loaded.delete("other-prep");
    expect(head()).toBe(start);
    expect(await run(create)).toContain("Independent review and publication pending");
    const created = head();
    expect(pilot.git("rev-parse", "HEAD^")).toBe(start);
    expect((await handoff()).code).toBe(1);
    const prior = seeded ? seed : dir + "/research/2026-12-11-craft-cart.md";
    repo.write(prior, "Changed after creation\n");
    expect((await invoke({ action: "ask" })).code).toBe(1);
    repo.write(prior, repo.git("show", "HEAD:" + prior) + "\n");
    const invite = await run({ action: "ask" });
    expect(invite).not.toContain(created);
    expect(invite).toContain("independent local review");
    expect(await run({ action: "ask" })).toBe(invite);
    const pending = approve("invite-review", invite);
    pending.text += " later";
    expect((await handoff()).code).toBe(1);
    expect(head()).toBe(created);
    expect(pilot.git("diff", "--name-only", start, created).split("\n").sort()).toEqual(files.map(f => dir + "/" + f.path).sort());
    expect(pilot.git("show", "HEAD:" + dir + "/phases/phase-2-post.md")).toContain("- [ ] Gate: owner approval");
    expect(repo.git("rev-parse", "HEAD")).toBe(start);
    expect(repo.git("ls-remote", "origin")).toBe(refs);
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
    for (const file of ["spec-driven-pickup.json", "spec-board"]) expect(existsSync(join(cwd, ".git", file))).toBeFalse();
    expect([...sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally {
    sessions.stop();
    catalog.stop();
  }
}
