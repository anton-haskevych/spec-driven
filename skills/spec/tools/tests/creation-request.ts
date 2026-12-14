import { expect } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadNodes } from "../graph/nodes";
import { FILES_ONLY } from "../plan/read-plans";
import { readySet } from "../ready/ready-set";
import { renderPrGroups } from "../ready/render";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { brief, dir, own, quote, research, slug } from "./planning-fixture";
import { capture, planningSession } from "./planning-live-cases";
import { JOINED_STUB } from "./tree";

type Session = ReturnType<typeof planningSession>;
const wave = dir + "/research/2026-12-11-wave-1-cart.md";
const product = dir + "/product-brief.md";
const progress = dir + "/progress.md";
const taxonomy = "## status\n- `active`\n## area\n- `shop`\n## domain\n- `pricing`\n## scope\n- `bugfix`\n";

function proposal() {
  return completePlan("propose").files.map(({ path, text }) => ({
    path, text: text.replace("status: draft", "status: active").replace("pr: A", "pr: A\ngate: design")
      .replace("- [ ] Compute both", "- [ ] Gate: owner accepts calculation\n- [ ] Compute both"),
  }));
}

async function approvedResearch(session: Session, pilot: WorkingCopy) {
  const { next, answer, pending } = session;
  next(capture.request);
  await pending(capture);
  next("prep " + slug);
  const question = await pending({ action: "prep", brief });
  expect(question).toContain(quote);
  answer(question, "research");
  expect(await pending({ action: "research" })).toContain("status: active");
  research(pilot);
  pilot.commitAll("Save both waves");
}

async function verifyDraft(session: Session, pilot: WorkingCopy) {
  const { invoke, pending, answer, head } = session;
  const files = proposal();
  const draft = { action: "propose", files } as const;
  const base = head();
  for (const [from, to] of [
    ["domain: [pricing]", "domain: [bad]"], ["needs: [1]", "needs: [9]"],
    ["- [ ] Gate: owner approval", "- [x] Gate: owner approval"], ["code: false", "code: false\npr: B"],
    ["principle-subtotal.md", "missing.md"], ["status: active", "status: active\nneeds: [absent]"],
  ] as const) {
    const invalid = files.map(({ path, text }) => ({ path, text: text.replace(from, to) }));
    expect((await invoke({ ...draft, files: invalid })).code, from).toBe(1);
  }
  const question = await pending(draft);
  for (const file of files) expect(question).toContain(file.text);
  expect(head()).toBe(base);
  expect(pilot.git("status", "--porcelain")).toBe("");
  answer(question, "create");
  return { action: "create", files } as const;
}

async function staleDecisions(session: Session, repo: TestRepo, pilot: WorkingCopy, create: Awaited<ReturnType<typeof verifyDraft>>) {
  const { invoke, turns, setActor, head } = session;
  const base = head();
  const changed = create.files.map(file => file.path === "design.md" ? { ...file, text: file.text + "New scope" } : file);
  expect((await invoke({ ...create, files: changed })).code).toBe(1);
  setActor("different");
  expect((await invoke(create)).code).toBe(1);
  setActor(own);
  const researchReply = turns.at(-2)!.items[0]!;
  const exact = researchReply.content;
  researchReply.content = [{ type: "text", text: "Looks good" }];
  expect((await invoke(create)).code).toBe(1);
  researchReply.content = exact;
  repo.write(progress, JOINED_STUB);
  expect((await invoke(create)).error).toContain("board");
  expect(readFileSync(join(repo.dir, progress), "utf8")).toBe(JOINED_STUB);
  rmSync(join(repo.dir, progress));
  const branch = pilot.git("branch", "--show-current");
  pilot.git("switch", "-qc", "new-research");
  pilot.write(wave.replace("wave-1", "wave-3"), "---\nlens: implementation\nwave: 3\n---\nMore findings\n");
  pilot.commitAll("Change approved parent");
  expect((await invoke(create)).code).toBe(1);
  expect(pilot.git("status", "--porcelain")).toBe("");
  pilot.git("switch", "-q", branch);
  expect(head()).toBe(base);
  expect(pilot.git("status", "--porcelain")).toBe("");
  expect(existsSync(join(pilot.dir, progress))).toBeFalse();
}

function checkPlan(pilot: WorkingCopy, base: string, files: ReturnType<typeof proposal>) {
  expect(pilot.git("rev-parse", "HEAD^")).toBe(base);
  expect(pilot.git("log", "-1", "--format=%B")).toContain("Independent review and publication pending");
  expect(pilot.git("diff", "--name-only", base, "HEAD").split("\n").sort()).toEqual(files.map(f => dir + "/" + f.path).sort());
  for (const { path, text } of files) expect(readFileSync(join(pilot.dir, dir, path), "utf8")).toBe(text);
  expect(readFileSync(join(pilot.dir, product), "utf8")).toBe(brief + "\n\n## Original idea\n\n" + quote + "\n");
  const nodes = loadNodes(pilot.dir, FILES_ONLY);
  const node = nodes.get(slug)!;
  expect(node.meta).toMatchObject({ area: ["shop"], domain: ["pricing"], scope: ["bugfix"] });
  const state = FILES_ONLY.state(node.spec);
  expect(renderPrGroups(state)).toContain("PR A: phases 1");
  expect(renderPrGroups(state)).toContain("Task phases (no PR): 2");
  expect(state.phases.map(p => p.gate)).toEqual(["design", "outward"]);
  expect(readySet(state, nodes)).toMatchObject({ ready: [{ id: "1" }], waiting: [{ phase: { id: "2" } }] });
}

export async function createApprovedPlan(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  const original = repo.git("rev-parse", "HEAD");
  pilot.write(".claude/taxonomy.md", taxonomy);
  pilot.commitAll("Active-only taxonomy");
  const session = planningSession(repo, pilot);
  const { sessions, pkg, invoke, pending, refs, head } = session;
  try {
    const before = refs();
    await approvedResearch(session, pilot);
    pilot.write(wave.replace("wave-1", "wave-2"), "---\nlens: implementation\nwave: 2\n---\nAdditional findings\n");
    pilot.commitAll("Extend the original research");
    const create = await verifyDraft(session, pilot);
    await staleDecisions(session, repo, pilot, create);
    const base = head();
    expect(await pending(create)).toContain("Created locally at " + head());
    checkPlan(pilot, base, create.files);
    const created = head();
    expect((await invoke(create)).code).toBe(1);
    const invite = await invoke({ action: "review", stage: "question" });
    expect(invite.code, invite.error).toBe(0);
    expect(invite.out).toContain("independent local review");
    expect(invite.out).not.toContain(created);
    expect(head()).toBe(created);
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
    expect(refs()).toBe(before);
    for (const copy of [repo, pilot]) {
      expect(copy.git("status", "--porcelain", "--ignored")).toBe("");
      expect(copy.git("for-each-ref", "refs/spec-board")).toBe("");
      for (const path of ["spec-board", "spec-driven-pickup.json"]) expect(existsSync(join(copy.dir, ".git", path))).toBeFalse();
    }
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "thread/items/list"]));
    expect(pkg.catalog.methods).toEqual(new Set(["plugin/installed", "skills/list"]));
  } finally {
    sessions.stop();
    pkg.catalog.stop();
  }
}

export async function replacedWave(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  pilot.write(".claude/taxonomy.md", taxonomy);
  pilot.write(product, brief);
  pilot.commitAll("Committed brief");
  const { pkg, sessions, next, answer, pending, invoke, head, refs } = planningSession(repo, pilot);
  try {
    const before = refs();
    next("prep " + slug);
    answer(await pending({ action: "prep" }), "research");
    await pending({ action: "research" });
    research(pilot);
    pilot.commitAll("New snapshots");
    const altered = "---\nlens: implementation\nwave: 1\n---\nReplaced decisions\n";
    pilot.write(wave, altered);
    pilot.commitAll("Overwrite an existing snapshot");
    const base = head();
    const refusal = await invoke({ action: "propose", files: proposal() });
    expect(refusal.code).toBe(1);
    expect(refusal.error).toContain("research");
    expect(head()).toBe(base);
    expect(readFileSync(join(pilot.dir, wave), "utf8")).toBe(altered);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(refs()).toBe(before);
  } finally {
    sessions.stop();
    pkg.catalog.stop();
  }
}
