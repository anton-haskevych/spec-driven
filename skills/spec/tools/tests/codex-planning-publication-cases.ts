import { expect } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import {
  inspectPlanningPublication, preparePlanningPublication, publicationApproval, sendPlanningPublication, type PublicationDeps,
} from "../runtime/codex/planning-publication";
import { withWorkspaceLease } from "../workspaces/coordination";
import { planningAuthor } from "./codex-planning-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { dir, plan, research, slug, stub } from "./planning-fixture";

async function prepared(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  repo.write(SETTINGS_FILE, "---\ndocs: main\n---\n");
  repo.write("unrelated.md", "Keep this");
  stub(repo);
  repo.commitAll("earlier committed prep");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  const source = planningAuthor(realpathSync(pilot.dir), realpathSync(repo.dir));
  const origin = claimOriginKey(gitAt(repo.dir, runner));
  if (!origin.ok || !origin.value) throw Error("fixture origin");
  const project = { scope: source.scope, generation: "verified", originKey: origin.value, defaultBranch: "main",
    origin: realpathSync(repo.origin), main: repo.git("rev-parse", "HEAD") };
  const deps: PublicationDeps = { ...source.deps, runner, verifyProject: () => ({ ok: true, value: project }) };
  const head = () => pilot.git("rev-parse", "HEAD");
  const tip = () => repo.git("--git-dir", repo.origin, "rev-parse", "main");
  source.approve("research", pilot.git("rev-parse", "HEAD:" + dir + "/product-brief.md"));
  research(pilot);
  pilot.write("src/cart.ts", "unrelated local code");
  pilot.commitAll("research and local work");
  source.approve("create", head());
  plan(pilot);
  pilot.commitAll("local plan");
  const invite = source.approve("invite-review", head());
  const ready = await preparePlanningPublication(invite, deps);
  if (!ready.ok) throw Error(ready.reason);
  const draft = ready.value;
  const turn = "publication-turn";
  const prompt = publicationApproval(draft);
  function approve() {
    source.questions.set(source.turns[0]!.id, prompt.question);
    source.turns[0]!.status = "completed";
    source.turns.unshift({ id: turn, status: "inProgress" });
    source.messages.set(turn, prompt.reply);
  }
  return { source, draft, project, deps, invite, head, tip, approve, turn, prompt,
    send: () => sendPlanningPublication(draft, turn, deps) };
}

export async function approvedPublication(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { draft, source, project, deps, turn, send, tip, approve, head, prompt } = await prepared(repo, pilot, runner);
  expect(tip()).toBe(project.main);
  expect((await send()).ok).toBe(false);
  approve();
  source.messages.set(turn, "yes");
  expect((await send()).ok).toBe(false);
  source.messages.set(turn, prompt.reply);
  expect((await sendPlanningPublication({ ...draft, publish: draft.head }, turn, deps)).ok).toBe(false);
  const overlap = await withWorkspaceLease(repo.dir, runner, send);
  expect(!overlap.ok && overlap.reason).toContain("lease held");
  source.messages.set(source.decisions[0]!.turn, "No.");
  expect((await send()).ok).toBe(false);
  source.messages.set(source.decisions[0]!.turn, source.decisions[0]!.userText);
  expect(tip()).toBe(project.main);
  repo.write("local.txt", "preserve this");
  expect(await send()).toEqual({ ok: true, value: draft.publish });
  expect(tip()).toBe(draft.publish);
  expect(head()).toBe(draft.head);
  expect(repo.git("rev-parse", "HEAD")).toBe(project.main);
  expect(repo.git("status", "--porcelain")).toBe("?? local.txt");
  expect(pilot.git("show", "HEAD:src/cart.ts")).toBe("unrelated local code");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  expect(remote("show", "main:unrelated.md")).toBe("Keep this");
  expect(remote("ls-tree", "main", "--", "src")).toBe("");
  expect(remote("rev-parse", "main:" + dir)).toBe(pilot.git("rev-parse", "HEAD:" + dir));
  expect(remote("for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
}

export async function publicationRefusals(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { project, deps, source, approve, send, tip, turn, prompt } = await prepared(repo, pilot, runner);
  approve();
  project.generation = "replacement";
  expect((await send()).ok).toBe(false);
  project.generation = "verified";
  repo.git("remote", "set-url", "--push", "origin", repo.dir);
  expect((await send()).ok).toBe(false);
  repo.git("remote", "set-url", "--push", "origin", repo.origin);
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  expect((await send()).ok).toBe(false);
  repo.write(SETTINGS_FILE, "---\ndocs: main\n---\n");
  const observe = deps.observe;
  for (const ref of [claimRef(slug, "1"), RECORD_REF]) {
    let observations = 0;
    deps.observe = async (input) => {
      const latest = await observe(input);
      if (++observations === 2) repo.git("--git-dir", repo.origin, "update-ref", ref, "main");
      return latest;
    };
    expect((await send()).ok).toBe(false);
    expect(observations).toBe(2);
    repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
  }
  let reads = 0;
  deps.observe = async (input) => {
    const latest = await observe(input);
    if (++reads === 2) source.messages.set(turn, "Stop.");
    return latest;
  };
  expect((await send()).ok).toBe(false);
  expect(reads).toBe(2);
  source.messages.set(turn, prompt.reply);
  deps.observe = observe;
  deps.env = { CODEX_THREAD_ID: source.scope.author.id + "-other" };
  expect((await send()).ok).toBe(false);
  expect(tip()).toBe(project.main);
}

export async function publicationRace(repo: TestRepo, pilot: WorkingCopy, runner: Runner, race: "lost" | "moved") {
  const { draft, deps, approve, send, tip, head, turn } = await prepared(repo, pilot, runner);
  approve();
  let sends = 0;
  deps.runner = { run(argv, options) {
    if (!argv.includes("push")) return runner.run(argv, options);
    sends++;
    if (race === "moved") {
      repo.write("concurrent.md", "preserve");
      repo.commitAll("competing commit");
      repo.git("push", "-q", "origin", "main");
    }
    const sent = runner.run(argv, options);
    return race === "lost" ? { code: 1, stdout: "", stderr: "connection lost" } : sent;
  } };
  const result = await send();
  expect(!result.ok && result.reason).toContain("Reconcile");
  expect(tip()).toBe(race === "lost" ? draft.publish : repo.git("rev-parse", "HEAD"));
  expect(head()).toBe(draft.head);
  const file = join(pilot.dir, ".git/spec-board/planning-publication-" + slug + ".json");
  const saved = readFileSync(file, "utf8");
  expect(JSON.parse(saved)).toMatchObject({ state: "pending", publish: draft.publish, head: draft.head });
  const inspected = inspectPlanningPublication(draft, turn, deps);
  if (race === "lost") expect(inspected).toEqual({ ok: true, value: draft.publish });
  else expect(inspected.ok).toBe(false);
  expect(inspectPlanningPublication(draft, "wrong", deps).ok).toBe(false);
  expect((await send()).ok).toBe(false);
  expect(readFileSync(file, "utf8")).toBe(saved);
  expect(sends).toBe(1);
}
