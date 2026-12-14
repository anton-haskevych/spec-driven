import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { runAuthorReviewCycle, type CycleStep } from "../runtime/codex/author-review-cycle";
import { requireKind, reviewCases, type ReviewStep } from "./author-review-cycle-cases";
import { cycleHost } from "./author-review-cycle-host";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { dir, own, research, slug, stub } from "./planning-fixture";
import { seedReviewRoles } from "./review-override";
import { recordPriorArt } from "./review-override-cycle";

async function prepareReview(pilot: WorkingCopy, f: ReturnType<typeof cycleHost>) {
  const { host, common } = f;
  const head = () => pilot.git("rev-parse", "HEAD");
  const author = (step: CycleStep) => runAuthorReviewCycle(step, host);
  async function pending(step: CycleStep) {
    const result = await author(step);
    requireKind(result, "pending");
    expect(result.ok).toBeFalse();
    return result.message;
  }
  stub(pilot);
  f.select("prep");
  seedReviewRoles(pilot);
  pilot.commitAll("Local brief and project override");
  const prep = { ...common, action: "prep" } as const;
  const other = { ...host.catalog, source: { ...host.catalog.source, key: "other" } };
  expect((await runAuthorReviewCycle(prep, { ...host, catalog: other })).kind).toBe("blocked");
  expect((await runAuthorReviewCycle(prep, { ...host, revision: "stale" })).kind).toBe("blocked");
  expect(f.sessionCalls).toEqual([]);
  f.plugin.enabled = false;
  expect((await author(prep)).kind).toBe("blocked");
  f.plugin.enabled = true;
  f.approve(await pending(prep), "research");
  expect(await pending({ ...common, action: "research" })).toContain("research only");
  research(pilot);
  pilot.commitAll("Record implementation and craft research");
  const files = completePlan("propose").files;
  f.approve(await pending({ ...common, action: "propose", files }), "create");
  const created = await pending({ ...common, action: "create", files });
  const base = head();
  expect(created).toContain(base);
  const invitation = { spec: slug, legacyProjectDir: common.legacyProjectDir };
  const handoff = { ...invitation, action: "handoff" } as const;
  f.approve(await pending({ ...invitation, action: "ask" }), "invite-review");
  f.threads.research = nativeThread("research", common.cwd, own);
  const forged = { ...handoff, author: own, approved: true };
  expect((await author(forged)).kind).toBe("blocked");
  expect(f.starts).toEqual([]);
  expect(await pending(handoff)).toContain("Findings and decisions pending");
  f.finishAuthor();
  return author;
}

async function checkCatalog(f: ReturnType<typeof cycleHost>, step: ReviewStep) {
  const { host } = f;
  for (const [offset, stage] of ["author-catalog", "reviewer-catalog", "catalog-recheck"].entries()) {
    const index = offset + 1;
    let reads = 0;
    const catalog: typeof host.catalog = {
      source: host.catalog.source,
      request(method, params, signal) {
        if (method === "skills/list" && ++reads === index) throw Error("private catalog details");
        return host.catalog.request(method, params, signal);
      },
    };
    const failure = await runAuthorReviewCycle(step, { ...f.reviewer, catalog });
    requireKind(failure, "blocked");
    expect(reads).toBe(index);
    expect(failure.reason).not.toContain("private catalog details");
    expect(failure.reason).toContain("[" + stage + "/skills/list]");
    expect(failure).not.toHaveProperty("tasks");
    if (index === 3) expect("reports" in failure && failure.reports.length).toBe(3);
  }
}

export async function authorReviewCycle(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const f = cycleHost(repo, pilot, runner);
  const { host } = f;
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const author = await prepareReview(pilot, f);
  await reviewCases(pilot, f, {
    recordPriorArt,
    reviewer: step => runAuthorReviewCycle(step, f.reviewer), author,
    afterThree: step => checkCatalog(f, step),
  });
  expect(f.starts).toEqual(["thread/start", "turn/start"]);
  expect(f.sessionCalls).not.toContain("plugin/installed");
  expect(f.sessionCalls).not.toContain("skills/list");
  expect(new Set(f.catalogCalls)).toEqual(new Set(["plugin/installed", "skills/list"]));
  expect(existsSync(join(host.cwd, ".git/spec-board"))).toBeFalse();
  expect(refs()).toBe(before);
  for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
}
