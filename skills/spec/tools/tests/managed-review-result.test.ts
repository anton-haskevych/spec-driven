import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { CLAIM_REFS } from "../claims/remote-payload";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { runReviewPanel } from "../runtime/codex/review-panel";
import { verifyReviewerReceipts } from "../runtime/codex/reviewer-receipts";
import { otherCodexSource } from "./runtime-claim-factories";
import { assessment, message } from "./codex-reviewer-receipts-fixture";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { managedResult } from "./managed-review-origin-fixture";
import { copyTestPackage, reviewProjects } from "./review-package";

const reviewTree = reviewProjects();
let tree: ReturnType<typeof reviewTree>;
beforeEach(() => { tree = reviewTree(); });
afterEach(() => tree.cleanup());

function fixture(joined = false, stage: "plan" | "published" = "published") {
  return managedResult(tree, joined, stage);
}

test("joined plans retain their published version and cannot fall back to files", async () => {
  const f = await fixture(true);
  expect((await f.receive()).ok).toBeTrue();
  const { record } = f.recipient.plans;
  if (record.kind !== "read") throw Error("fixture plan");
  const view = viewOf(joinedDocs("checkout", [phaseDoc()], { planVersion: 8 }), record.view.tip);
  for (const plans of [planSourceOf({ ...record, view }), planSourceOf({ ...record, live: false }), planSourceOf({ kind: "none" })]) {
    f.recipient.plans = plans;
    expect((await f.receive()).ok).toBeFalse();
  }
});

test("Claude receives the immutable result with all five verdicts, never approval or a repeated send", async () => {
  const f = await fixture();
  const delivered = await f.receive();
  expect(delivered).toMatchObject({ ok: true, value: { kind: "findings", artifact: f.record,
    author: f.recipient.current.author, reviewer: f.confirmation.reviewer, publishedAt: f.scope.publishedAt } });
  if (!delivered.ok) throw Error(delivered.reason);
  expect(delivered.value.specialists).toHaveLength(5);
  expect(delivered.value.specialists[1]).toEqual({ role: "integration-architect", verdict: "rethink" });
  expect(delivered.value).not.toHaveProperty("approved");
  expect(JSON.stringify(delivered.value)).not.toContain("Private advice.");
  expect(await f.receive()).toEqual(delivered);
  expect(f.runner.calls.some(call => call.includes("push"))).toBeFalse();
});

test("a confirmed reviewer and an independent publication turn are both required", async () => {
  const f = await fixture();
  const read = f.authority.confirmed;
  const denied = async () => ({ ok: false, reason: "absent" } as const);
  f.authority.confirmed = denied;
  expect((await f.receive()).ok).toBeFalse();
  f.authority.confirmed = read;
  f.authority.publication = async () => ({ ok: true, value: { ...f.publication, turn: f.invitation.reviewTurn } });
  expect((await f.receive()).ok).toBeFalse();
  f.authority.publication = denied;
  expect((await f.receive()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

test("a different invitation, plan, root or installation cannot inherit publication", async () => {
  tree.reviewRoot = join(realpathSync(tree.root), "isolated-package");
  await copyTestPackage(tree.reviewRoot, ["codex/managed-review-assignment.ts"]);
  const f = await fixture();
  const script = join(tree.reviewRoot, "skills/spec/tools/runtime/codex/managed-review-assignment.ts");
  const bytes = readFileSync(script);
  try {
    writeFileSync(script, "changed at the same version");
    expect((await f.receive()).ok).toBeFalse();
    expect(f.runner.calls.some(args => args.includes("push"))).toBeFalse();
  } finally {
    writeFileSync(script, bytes);
  }
  expect((await f.receive()).ok).toBeTrue();
  const { scope } = f.invitation;
  for (const change of [{ originKey: "other" }, { generation: "old" }, { spec: "other" }, { head: "d".repeat(40) },
    { plan: { kind: "joined", version: 4 } as const }, { recordHead: "e".repeat(40) }]) {
    f.authority.invitation.read = async () => ({ ok: true, value: { ...f.invitation,
      scope: { ...scope, publication: { ...scope.publication, ...change } } } });
    expect((await f.receive()).ok).toBeFalse();
  }
  f.authority.invitation.read = async () => ({ ok: true, value: f.invitation });
  f.scope.confirmation.invitation.scope.reviewer.installation.root = "/different";
  expect((await f.receive()).ok).toBeFalse();
  f.scope.confirmation = structuredClone(f.confirmation);
  f.confirmation.firstTurn = "substitute";
  expect((await f.receive()).ok).toBeFalse();
});

test("independent roots require complete observations and the exact Claude recipient", async () => {
  const f = await fixture();
  const snapshot = f.recipient.snapshot;
  const [author, reviewer] = snapshot.sessions;
  for (const patch of [{ parent: author!.ref }, { continuation: author!.ref }, { status: "busy" as const }]) {
    f.recipient.snapshot = { ...snapshot, sessions: [author!, { ...reviewer!, ...patch }] };
    expect((await f.receive()).ok).toBeFalse();
  }
  f.recipient.snapshot = { ...snapshot, coverage: snapshot.coverage.slice(1) };
  expect((await f.receive()).ok).toBeFalse();
  f.recipient.snapshot = snapshot;
  f.recipient.current = { ...f.recipient.current, author: { ...f.recipient.current.author, id: crypto.randomUUID() } };
  expect((await f.receive()).ok).toBeFalse();
});

test("a missing council result, substituted specialist, copied root or false verdict blocks delivery", async () => {
  const f = await fixture();
  const first = f.council.get("council-1")!;
  f.council.delete("council-1");
  expect((await f.receive()).ok).toBeFalse();
  f.council.set("council-1", first);
  const root = f.threads.get("owner")!.thread;
  root.forkedFromId = "earlier";
  expect((await f.receive()).ok).toBeFalse();
  root.forkedFromId = null;
  const [council] = f.panel.result.seats;
  council!.status = "missing";
  expect((await f.receive()).ok).toBeFalse();
  council!.status = "reported";
  const rows = f.rows.get("e")!;
  f.rows.delete("e");
  expect((await f.receive()).ok).toBeFalse();
  f.rows.set("e", rows);
  f.rows.get("b")![1]!.item = message(assessment("sound"));
  expect((await f.receive()).ok).toBeFalse();
  expect(f.calls).toContain("thread/items/list b");
});

test("a managed findings approval cannot include an extra spec document", async () => {
  const f = await fixture();
  f.diff.stdout += f.diff.stdout.replace(f.record.path, "design.md");
  expect((await f.receive()).ok).toBeFalse();
});

test("a changed draft, old review edit, extra code or unconfirmed origin cannot deliver", async () => {
  const f = await fixture();
  const original = f.diff.stdout;
  f.recordBlob.stdout += "\nNew finding.";
  expect((await f.receive()).ok).toBeFalse();
  f.recordBlob.stdout = f.record.text;
  f.diff.stdout = original.replace(":000000", ":100644").replace(" A\0", " M\0");
  expect((await f.receive()).ok).toBeFalse();
  f.diff.stdout = original + original.replace("docs/specs/checkout/", "src/");
  expect((await f.receive()).ok).toBeFalse();
  f.diff.stdout = original;
  f.listed.stdout = f.listed.stdout.replaceAll(f.scope.publishedAt, f.invitation.scope.publication.head);
  expect((await f.receive()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

test.each(["approval", "record", "claim", "tip", "plan"])("recheck %s after native evidence", async change => {
  const f = await fixture();
  let count = 0;
  f.authority.publication = async () => {
    if (++count === 2) {
      if (change === "approval") return { ok: false, reason: "withdrawn" };
      if (change === "record") f.listed.stdout += f.scope.reviewedAt + "\t" + RECORD_REF + "\n";
      if (change === "claim") f.listed.stdout += f.scope.reviewedAt + "\t" + CLAIM_REFS + "/checkout/1\n";
      if (change === "tip") f.listed.stdout = f.listed.stdout.replaceAll(f.scope.publishedAt, "d".repeat(40));
      if (change === "plan") f.recipient.plans = { ...f.recipient.plans, pending: 1 };
    }
    return { ok: true, value: f.publication };
  };
  expect((await f.receive()).ok).toBeFalse();
  expect(count).toBe(2);
});

test("Claude scope alone cannot enter the local Codex panel or verify local receipts", async () => {
  const f = await fixture(false, "plan");
  const { panel, draft } = f.panel;
  const { pickup, owner, author } = panel;
  const local = await runReviewPanel({ pickup, owner, author }, {
    ...f.ports, reads: f.inputs.reads, delegate: async () => { throw Error("unexpected delegation"); },
  });
  expect(local).toMatchObject({ ok: false, seats: [], batches: [] });
  expect((await verifyReviewerReceipts(f.inputs.reads, panel, draft)).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

test("composition refuses unverifiable approvals, mixed sources and a normalized self-review before reading delegates", async () => {
  const f = await fixture(false, "plan");
  const { confirmation, inputs, invitation } = f;
  const original = inputs.confirmed;
  inputs.confirmed = async () => ({ ok: false, reason: "missing" });
  expect((await f.compose()).ok).toBeFalse();
  inputs.confirmed = original;
  const reviewer = confirmation.reviewer;
  const author = invitation.scope.publication.author;
  for (const substitute of [author, { ...reviewer, source: otherCodexSource },
    { ...reviewer, id: author.id.replaceAll("-", "").toUpperCase() }]) {
    confirmation.reviewer = substitute;
    expect((await f.compose()).ok).toBeFalse();
  }
  confirmation.reviewer = reviewer;
  confirmation.invitation.reviewTurn = invitation.publicationTurn;
  expect((await f.compose()).ok).toBeFalse();
  invitation.reviewTurn = invitation.publicationTurn;
  expect((await f.compose()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

test("missing seats stop synthesis and stale approval or head invalidates completed composition", async () => {
  const f = await fixture(false, "plan");
  let synthesized = 0;
  const synthesize = f.ports.synthesize;
  f.ports.synthesize = async reports => {
    synthesized++;
    return synthesize(reports);
  };
  for (const role of ["council-2", "integration-architect"]) {
    const id = f.assignments.get(role)!;
    f.assignments.delete(role);
    expect((await f.compose()).ok).toBeFalse();
    f.assignments.set(role, id);
  }
  expect(synthesized).toBe(0);
  const read = f.inputs.invitation.read;
  f.ports.synthesize = async reports => {
    f.inputs.invitation.read = async () => ({ ok: false, reason: "withdrawn" });
    return synthesize(reports);
  };
  expect((await f.compose()).ok).toBeFalse();
  expect(f.inputs.invitation.read).not.toBe(read);
  f.inputs.invitation.read = read;
  f.ports.synthesize = async reports => {
    f.listed.stdout = f.listed.stdout.replaceAll(f.invitation.scope.publication.head, "f".repeat(40));
    return synthesize(reports);
  };
  expect((await f.compose()).ok).toBeFalse();
  expect(f.listed.stdout).toContain("f".repeat(40));
  expect(f.runner.calls.some(call => call.includes("push"))).toBeFalse();
});

test("even an unchanged verdict cannot hide a changed native report", async () => {
  const f = await fixture();
  f.rows.get("b")![1]!.item = message("New evidence.\n" + assessment("rethink"));
  expect((await f.receive()).ok).toBeFalse();
  expect(f.calls).toContain("thread/items/list b");
});
