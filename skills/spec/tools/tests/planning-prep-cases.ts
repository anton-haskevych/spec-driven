import { planningParity, researchOnly } from "./planning-parity";
import { joinedReviewCase } from "./joined-review-case";
import { sharedReviewCases } from "./shared-review-cases";
import { filePublicationCases } from "./managed-plan-request";
import { spinOffLaunchCases } from "./spin-off-launch";
import { expect } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import { createApprovedPlan, replacedWave } from "./creation-request";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { ideaPromotionCases } from "./idea-promotion-cases";
import { promoteRequestedIdea } from "./idea-promotion-request";
import { prepAuthor, savedApproval } from "./installed-author-approval-cases";
import { latePlanningChange, planningEntryCycle, resumePlanningEntry } from "./planning-entry-cases";
import { brief, dir, plan, quote, research, slug } from "./planning-fixture";
import { JOINED_STUB } from "./tree";
import { reviewLaunchCases } from "./review-launch-cases";

const wave = dir + "/research/2026-12-11-wave-1-cart.md";
const product = dir + "/product-brief.md";
const saved = brief + "\n" + quote;

function startResearch(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  research({ write(path, text) { if (path === wave) repo.write(path, text); } });
  repo.write(dir + "/CLAUDE.md", "---\nstatus: prep\n---\n# Cart\nKeep my notes.\n");
  repo.commitAll("Started research before saving the brief");
  pilot.git("fetch", "-q", repo.dir, "main");
  pilot.git("merge", "--ff-only", "FETCH_HEAD");
  return pilot.git("rev-parse", "HEAD");
}

async function resumeResearch(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const before = startResearch(repo, pilot);
  const { common, prep, confirm, run, reply } = prepAuthor(repo, pilot, runner);
  const orientation = await confirm();
  expect(orientation).toContain(wave);
  expect(orientation).not.toContain("Approve research");
  expect(await confirm()).toBe(orientation);
  expect(pilot.git("rev-parse", "HEAD")).toBe(before);
  expect(existsSync(join(pilot.dir, product))).toBeFalse();
  const question = await confirm(saved);
  expect(question).toContain(saved);
  expect(await confirm()).toBe(question);
  expect((await run({ ...prep, brief: "Replace" })).ok).toBeFalse();
  const recon = { ...common, action: "research" } as const;
  expect((await run(recon)).ok).toBeFalse();
  reply("research", question);
  expect(await run(recon)).toMatchObject({ ok: true, value: expect.stringContaining("research only") });
  expect(pilot.git("rev-parse", "HEAD^")).toBe(before);
  expect(pilot.git("diff", "--name-only", before)).toBe(product);
  expect(repo.git("rev-parse", "HEAD")).toBe(before);
  for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain", "--ignored")).toBe("");
}

async function conflictingPrep(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const before = startResearch(repo, pilot);
  const { run, history, prep, next, selections } = prepAuthor(repo, pilot, runner);
  const save = { ...prep, brief: saved };
  pilot.write(product, "Unfinished brief");
  expect((await run(save)).ok).toBeFalse();
  pilot.git("add", product);
  expect((await run(save)).ok).toBeFalse();
  expect(pilot.git("show", ":" + product)).toBe("Unfinished brief");
  pilot.git("rm", "--cached", "-q", product);
  rmSync(join(pilot.dir, product));
  for (const path of Object.values(ideaPaths(slug))) {
    repo.write(path, quote);
    expect((await run(save)).ok).toBeFalse();
    rmSync(join(repo.dir, path));
  }
  repo.write(dir + "/progress.md", JOINED_STUB);
  expect(await run(save)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  rmSync(join(repo.dir, dir, "progress.md"));
  history.nextCursor = "older";
  expect((await run(save)).ok).toBeFalse();
  history.nextCursor = null;
  next("again", "prep " + slug);
  selections.set("again", 0);
  expect((await run(save)).ok).toBeFalse();
  expect(pilot.git("rev-parse", "HEAD")).toBe(before);
  plan(pilot);
  pilot.commitAll("Existing file plan");
  const fresh = prepAuthor(repo, pilot, runner);
  for (const step of [prep, save]) {
    expect(await fresh.run(step)).toMatchObject({ ok: false, reason: expect.stringContaining("already exists") });
  }
  expect(pilot.git("status", "--porcelain")).toBe("");
}

async function obsoleteBrief(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  pilot.write(product, saved);
  pilot.commitAll("First brief");
  const { confirm, reply, run, common } = prepAuthor(repo, pilot, runner);
  reply("research", await confirm());
  const recon = { ...common, action: "research" } as const;
  research(pilot);
  pilot.commitAll("Research only");
  expect((await run(recon)).ok).toBeTrue();
  pilot.write(product, "New direction");
  pilot.commitAll("Replacement");
  pilot.write(product, saved);
  pilot.commitAll("Restore text without restoring approval");
  const head = pilot.git("rev-parse", "HEAD");
  expect((await run(recon)).ok).toBeFalse();
  expect(pilot.git("rev-parse", "HEAD")).toBe(head);
  expect(pilot.git("status", "--porcelain")).toBe("");
}

function lateIdea(kind: "original index" | "ignored") {
  return async (repo: TestRepo, pilot: WorkingCopy, runner: Runner) => {
    const before = startResearch(repo, pilot);
    const { open } = ideaPaths(slug);
    const { prep, run } = prepAuthor(repo, pilot, {
      run(argv, options) {
        const result = runner.run(argv, options);
        if (argv.includes("read-tree") && argv.includes("-u") && !result.code) {
          if (kind === "original index") {
            repo.write(open, quote);
            repo.git("add", open);
            rmSync(join(repo.dir, open));
          } else {
            pilot.write(".git/info/exclude", "/" + open + "\n");
            pilot.write(open, quote);
          }
        }
        return result;
      },
    });
    expect(await run({ ...prep, brief: saved })).toMatchObject({
      ok: false, reason: expect.stringContaining("Inspect staged local files"),
    });
    expect(pilot.git("rev-parse", "HEAD")).toBe(before);
    expect(pilot.git("diff", "--cached", "--name-only")).toBe(product);
    expect(pilot.git("show", ":" + product)).toBe(saved);
    if (kind === "original index") expect(repo.git("show", ":" + open)).toBe(quote);
    else expect(pilot.git("ls-files", "--ignored", "--others", "--exclude-standard")).toBe(open);
  };
}

export const planningEntryCases = [
  ["planning parity keeps real revisions in one session", planningParity, 180000],
  ["planning parity respects research only", researchOnly, 90000],
  ...filePublicationCases,
  joinedReviewCase,
  ...sharedReviewCases,
  ...spinOffLaunchCases,
  ["private create preserves the approved plan through the review question", createApprovedPlan, 180000],
  ["private proposal refuses a rewritten research wave before staging", replacedWave, 90000],
  ["private planning preserves the exact idea through single-turn capture and explicit prep", promoteRequestedIdea, 120000],
  ...ideaPromotionCases.map(([name, scenario]) => [name, scenario, 120000] as const),
  ["installed planning entry captures an idea and creates only the approved local plan", planningEntryCycle, 120000],
  ["installed planning entry resumes a brief and refuses an ambiguous answer", resumePlanningEntry, 30000],
  ["installed planning entry preserves staged work if approval changes", latePlanningChange, 60000],
  ["saved cart brief requires separate research and exact preview decisions", savedApproval, 120000],
  ["research approval follows new findings but expires when the same brief is restored", obsoleteBrief, 60000],
  ["private prep resumes committed research and saves just the missing brief", resumeResearch, 120000],
  ["private prep rejects competing work and incomplete author history", conflictingPrep, 120000],
  ["private prep preserves a competing staged idea hidden from disk", lateIdea("original index"), 60000],
  ["private prep preserves an ignored idea arriving during staging", lateIdea("ignored"), 60000],
  ...reviewLaunchCases,
] as const;
