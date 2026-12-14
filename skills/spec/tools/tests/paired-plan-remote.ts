import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AsyncRunner, Runner } from "../core/run";
import { hasBoardBanner } from "../plan/banner";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { runPairedPlan, type PairedPlan, type PlanScope } from "../runtime/codex/paired-plan";
import type { RuntimeId } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { pointer, SPEC } from "./join-fixtures";
import { pairedFixture } from "./paired-board-remote";

export async function pairedPlanChecks(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner, first: RuntimeId) {
  const { cwd, common, installations, generation, caller, activity, update, claudeRoot } = pairedFixture(repo, runner);
  const claude = await caller("claude");
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const hosts = { claude, codex };
  const second = first === "codex" ? "claude" : "codex";
  const { originKey } = claude.base.expected;
  if (!originKey) throw Error("missing fixture origin");
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const fromClaude: typeof runPairedPlan = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-plan.ts"))).runPairedPlan;
  const grants: PlanScope[] = [];
  const approve = async (scope: PlanScope) => {
    grants.push(scope);
    return { ok: true, value: true } as const;
  };
  const run = (runtime: RuntimeId, op: PairedPlan, grant: Parameters<typeof runPairedPlan>[2] = approve) => {
    const { selection, deps } = hosts[runtime];
    return (runtime === "claude" ? fromClaude : runPairedPlan)(selection, op, grant, { ...deps, asyncRunner });
  };
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const main = origin("rev-parse", "main");
  const tip = () => origin("rev-parse", RECORD_REF);
  const doc = (path: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const spec = SPEC;
  const request = { action: "join", generation, originKey, defaultBranch: "main", main, spec, expectedTip: null } as const;
  const phase = phaseDocPath(spec, "2");
  const progress = "docs/specs/" + spec + "/progress.md";
  const path = "docs/specs/" + spec + "/" + pointer("2");
  const original = readFileSync(join(cwd, path), "utf8");
  expect((await run(first, request, async () => ({ ok: false, reason: "declined" }))).ok).toBeFalse();
  expect((await run(first, { ...request, main: "a".repeat(40) })).ok).toBeFalse();
  expect((await run(first, request, async scope => {
    activity[first] = "replacement";
    return approve(scope);
  })).ok).toBeFalse();
  expect((await run(first, request, async scope => {
    repo.write(path, original.replace("[ ] Alpha", "[x] Alpha"));
    return approve(scope);
  })).ok).toBeFalse();
  repo.write(path, original);
  expect(origin("for-each-ref", RECORD_REF)).toBe("");
  expect(origin("rev-parse", "main")).toBe(main);

  activity.loseReply = first === "claude";
  let result = await run(first, request);
  const joined = tip();
  const scope = grants.at(-1);
  expect(scope).toMatchObject({
    cwd, common, own: hosts[first].actor.ref, selectionId: activity[first], operation: request,
    transition: { from: null, to: 1 },
  });
  expect(scope?.transition.changes.find(file => file.path === phase)?.text).toBe(origin("show", joined + ":" + phase) + "\n");
  expect(scope?.transition.changes.map(file => file.path).sort()).toEqual(origin("ls-tree", "-r", "--name-only", joined).split("\n"));
  if (first === "claude") {
    expect(result).toMatchObject({ ok: false, attemptedSha: joined, attemptedBy: claude.actor });
    expect(origin("rev-parse", "main")).toBe(main);
    expect((await run(first, request)).ok).toBeFalse();
    result = await run(first, { ...request, expectedTip: joined });
    expect(grants.at(-1)?.transition).toEqual({ from: 1, to: 1, changes: [] });
  }
  const banner = origin("rev-parse", "main");
  expect(result).toMatchObject({ ok: true, recordSha: joined,
    value: { kind: first === "claude" ? "already" : "joined", sha: joined, main: banner } });
  expect(tip()).toBe(joined);
  expect(origin("rev-parse", banner + "^")).toBe(main);
  expect(hasBoardBanner(origin("show", banner + ":" + progress))).toBeTrue();
  expect(repo.git("rev-parse", "HEAD")).toBe(main);
  expect(doc(specDocPath(spec))).toMatchObject({ joinedFrom: main, planVersion: 1 });
  expect(doc(sessionDocPath(hosts[first].actor.ref))).toMatchObject({ ...hosts[first].actor, planVersion: 1 });

  repo.git("merge", "-q", "--ff-only", banner);
  activity.selected = update;
  const edit = { action: "plan", generation, command: "task", expectedTip: joined,
    intent: { action: "edit", spec, phase: "2", task: "2.1", text: "Approved edit" } } as const;
  expect((await run(second, { ...edit, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect((await run(second, edit, async scope => {
    scope.transition.changes.length = 0;
    return approve(scope);
  })).ok).toBeFalse();
  expect(tip()).toBe(joined);
  const changed = await run(second, edit);
  const landed = tip();
  expect(changed).toMatchObject({ ok: true, attemptedBy: hosts[second].actor, value: { kind: "landed", sha: landed } });
  expect(grants.at(-1)).toMatchObject({ operation: edit, transition: { from: 1, to: 2 } });
  expect(origin("rev-parse", landed + "^")).toBe(joined);
  expect(doc(sessionDocPath(hosts[second].actor.ref))).toMatchObject({ ...hosts[second].actor, planVersion: 2 });
  expect(doc(sessionDocPath(hosts[first].actor.ref))).toMatchObject({ ...hosts[first].actor, planVersion: 1 });
  expect(doc(phase)).toMatchObject({ tasks: [{ text: "Approved edit" }, { text: "Beta" }] });
  expect((await run(first, edit)).ok).toBeFalse();
  expect(await run(first, { ...edit, expectedTip: landed })).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(tip()).toBe(landed);
  expect(origin("rev-parse", "main")).toBe(banner);
  expect(listOutbox(outboxDir(common))).toBeEmpty();
  expect(repo.git("status", "--porcelain")).toBe("");
}
