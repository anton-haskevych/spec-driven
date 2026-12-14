import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import { commitOnto } from "../publish/commit-onto";
import { serializeDoc } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { publishManagedReview, receiveManagedReview } from "../runtime/codex/managed-review-result";
import { prepareReviewScope } from "../runtime/codex/managed-review-result-git";
import { viewOf } from "./fake-record";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { resultFixture } from "./managed-review-result-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { JOINED_STUB } from "./tree";

function record(repo: TestRepo, runner: Runner, owner: string) {
  const bare = gitAt(realpathSync(repo.origin), runner);
  const docs = joinedDocs("checkout", [phaseDoc()], { owner });
  const entries = Object.entries(docs).map(([path, doc]) => {
    const hash = bare.out(["hash-object", "-w", "--stdin"], { stdin: serializeDoc(doc) });
    if (!hash.ok) throw Error(hash.reason);
    return "100644 blob " + hash.value + "\t" + path + "\0";
  });
  const saved = commitOnto(bare, undefined, entries.join(""), "Board of " + owner);
  if (!saved.ok) throw Error(saved.reason);
  const view = viewOf(docs, { kind: "at", sha: saved.value });
  return { sha: saved.value, plans: planSourceOf({ kind: "read", live: true, view }) };
}

async function reviewedBoard(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  repo.write(".claude/agents/integration-architect.md", "Check totals.");
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write("docs/specs/checkout/CLAUDE.md", "# Checkout");
  repo.write("docs/specs/checkout/progress.md", JOINED_STUB);
  repo.write("docs/specs/checkout/phases/phase-1.md", "## Deliverables\n- [ ] Work\n");
  repo.commitAll("Published prose");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  pilot.git("remote", "set-url", "origin", realpathSync(repo.origin));
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const plan = record(repo, runner, "first");
  const changed = record(repo, runner, "second");
  remote("update-ref", RECORD_REF, plan.sha);
  const head = pilot.git("rev-parse", "HEAD");
  const f = await resultFixture(pilot.dir, runner, head, { plans: plan.plans, commands: true });
  pilot.write("docs/specs/checkout/" + f.record.path, f.record.text);
  pilot.commitAll("Review");
  const reviewedAt = pilot.git("rev-parse", "HEAD");
  const scope = prepareReviewScope({ confirmation: f.confirmation, reviewedAt, artifact: f.record },
    f.panel.panel.pickup, plan.plans, runner);
  if (!scope) throw Error("Missing prepared review");
  Object.assign(f.publication.scope, scope);
  return { scope, plan, changed, remote, f, head, reviewedAt };
}

async function joinedReview(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { scope, plan, changed, remote, f, head, reviewedAt } = await reviewedBoard(repo, pilot, runner);
  let attempts = 0;
  f.authority.runner = { run(argv, options) {
    if (argv[1] !== "push") return runner.run(argv, options);
    attempts++;
    runner.run(argv, options);
    return { code: 1, stdout: "", stderr: "lost reply" };
  } };
  const send = () => publishManagedReview(scope, f.publication.turn, f.authority);
  const read = f.authority.recipient;
  let reads = 0;
  f.authority.recipient = async () => {
    if (++reads === 2) f.recipient.plans = changed.plans;
    return read();
  };
  expect((await send()).ok).toBeFalse();
  expect(attempts).toBe(0);
  f.recipient.plans = plan.plans;
  expect((await send()).ok).toBeFalse();
  expect(remote("rev-parse", "main")).toBe(scope.publishedAt);
  remote("update-ref", "refs/heads/main", head);
  expect((await send()).ok).toBeFalse();
  expect(attempts).toBe(1);
  remote("update-ref", "refs/heads/main", scope.publishedAt);
  const receive = () => receiveManagedReview("checkout", { ...f.authority, runner, recipient: read });
  expect(await receive()).toMatchObject({ ok: true, value: { artifact: f.record, reviewedAt } });
  const otherTurn = { ...f.authority, publication: async () =>
    ({ ok: true, value: { ...f.publication, turn: "different-approval" } } as const) };
  expect((await receiveManagedReview("checkout", otherTurn)).ok).toBeFalse();
  expect(remote("rev-parse", RECORD_REF)).toBe(plan.sha);
  remote("update-ref", RECORD_REF, changed.sha);
  expect((await receive()).ok).toBeFalse();
}

export const joinedReviewCase = ["joined findings preserve the record and spend approval once", joinedReview, 120000] as const;
