import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { verifyPlanningTransition, type PlanningTransition } from "../runtime/codex/planning-transition";
import { planningAuthor } from "./codex-planning-fixture";
import type { Runner } from "../core/run";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { dir, plan, research, stub } from "./planning-fixture";
import { RECORD_REF } from "../record/layout";

export async function planningCycle(repo: TestRepo, pilot: WorkingCopy, isolatedRunner: Runner) {
  const { approve, deps, calls } = planningAuthor(realpathSync(pilot.dir), realpathSync(repo.dir));
  deps.runner = isolatedRunner;
  const verify = (input: PlanningTransition) => verifyPlanningTransition(input, deps);
  const head = () => pilot.git("rev-parse", "HEAD");
  const refs = () => pilot.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  stub(pilot);
  pilot.commitAll("approved brief");
  const brief = dir + "/product-brief.md";
  const recon = approve("research", pilot.git("rev-parse", "HEAD:" + brief), head());
  expect(await verify(recon)).toMatchObject({ ok: true, value: expect.stringContaining("research only") });
  research(pilot);
  pilot.commitAll("two lenses");
  const create = approve("create", head());
  expect(await verify(create)).toMatchObject({ ok: true, value: expect.stringContaining("local creation only") });
  const read = deps.readUserDecisions;
  let changed = false;
  deps.runner = { run(argv, options) {
    if (argv.includes("ls-remote")) changed = true;
    return isolatedRunner.run(argv, options);
  } };
  deps.readUserDecisions = async () => changed ? { ok: false, reason: "approval withdrawn" } : read();
  expect(await verify(create)).toEqual({ ok: false, reason: "approval withdrawn" });
  deps.readUserDecisions = read;
  deps.runner = isolatedRunner;
  pilot.git("update-index", "--assume-unchanged", brief);
  expect((await verify(create)).ok).toBe(false);
  pilot.git("update-index", "--no-assume-unchanged", brief);
  plan(pilot);
  pilot.commitAll("local plan");
  const invite = approve("invite-review", head());
  expect(await verify(invite)).toMatchObject({ ok: true, value: expect.stringContaining("not launched") });
  expect(calls.filter((method) => method.endsWith("/start"))).toEqual([]);
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(pilot.git("status", "--porcelain")).toBe("");
  const observe = deps.observe;
  deps.observe = async (input) => {
    const snapshot = await observe(input);
    pilot.git("--git-dir", repo.origin, "update-ref", RECORD_REF, "main");
    return snapshot;
  };
  expect(await verify(invite)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  expect(head()).toBe(invite.head);
}

export async function changedApproval(repo: TestRepo, pilot: WorkingCopy, isolatedRunner: Runner) {
  const { approve, deps, decisions, messages } = planningAuthor(realpathSync(pilot.dir), realpathSync(repo.dir));
  deps.runner = isolatedRunner;
  stub(pilot);
  research(pilot);
  pilot.commitAll("earlier author");
  const head = () => pilot.git("rev-parse", "HEAD");
  const brief = dir + "/product-brief.md";
  approve("research", pilot.git("rev-parse", "HEAD:" + brief));
  const create = approve("create", head());
  const read = deps.readUserDecisions;
  let reads = 0;
  deps.readUserDecisions = async () => {
    if (++reads === 2) messages.set(decisions[1]!.turn, "Wait.");
    return read();
  };
  const approved = decisions[1]!.userText;
  expect((await verifyPlanningTransition(create, deps)).ok).toBe(false);
  expect(reads).toBe(2);
  messages.set(decisions[1]!.turn, approved);
  pilot.write(brief, "Different business decision");
  pilot.commitAll("user changed the brief");
  expect((await verifyPlanningTransition({ ...create, head: head() }, deps)).ok).toBe(false);
  decisions[1]!.subject = head();
  expect((await verifyPlanningTransition({ ...create, head: head() }, deps)).ok).toBe(false);
  decisions[0]!.subject = pilot.git("rev-parse", "HEAD:" + brief);
  expect((await verifyPlanningTransition({ ...create, head: head() }, deps)).ok).toBe(false);
  const fresh = planningAuthor(realpathSync(pilot.dir), realpathSync(repo.dir));
  fresh.deps.runner = isolatedRunner;
  fresh.approve("research", decisions[0]!.subject);
  expect((await verifyPlanningTransition(fresh.approve("create", head()), fresh.deps)).ok).toBe(true);
  plan(pilot);
  pilot.write("src/cart.ts", "premature implementation");
  pilot.commitAll("plan plus unapproved code");
  const invite = fresh.approve("invite-review", head());
  expect((await verifyPlanningTransition(invite, fresh.deps)).ok).toBe(false);
  expect(pilot.git("show", "HEAD:src/cart.ts")).toBe("premature implementation");
}
