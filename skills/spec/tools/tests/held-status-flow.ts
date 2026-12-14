import { expect } from "bun:test";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { InteractivePrEvidence } from "../launch/interactive-pr";
import type { WorkingCopy } from "./git-repo";
import { heldResponse, page, thread } from "./held-pr-fixture";

interface Fixture {
  home: string;
  project: string;
  linked: WorkingCopy;
  first: Record<string, unknown>;
  turns: { id: string; status: string; items: unknown[] }[];
  skill: { type: string; name: string; path: string };
  pr: InteractivePrEvidence["pr"];
  read(receiver: boolean, args: string[]): Promise<{ ok: boolean; value?: unknown }>;
}

export async function heldStatusFlow({ home, project, linked, first, turns, skill, pr, read }: Fixture) {
  const original = linked.git("ls-remote", "--refs", "origin");
  const status = () => read(true, ["status"]);
  const refused = async () => expect((await status()).ok).toBeFalse();
  expect((await read(false, ["status"])).ok).toBeFalse();
  await refused();
  turns[0]!.status = "completed";
  const request = { type: "text", text: "babysit alpha A hold" };
  turns.push({ id: "watch", status: "inProgress", items: [
    { id: "watch-message", type: "userMessage", content: [request, skill] },
  ] });
  first.id = "substitute";
  await refused();
  first.id = "first-user";
  request.text = "babysit alpha A";
  await refused();
  request.text = "babysit alpha A hold";
  await heldHeads({ home, project, linked, pr, original }, status);
}

export type HeldHeads = Pick<Fixture, "home" | "project" | "linked" | "pr"> & { original: string };

export async function heldHeads({ home, project, linked, pr, original }: HeldHeads, status: () => Promise<{ ok: boolean; value?: unknown }>) {
  const common = join(project, ".git");
  const records = readdirSync(common).filter(file => file.startsWith("spec-driven-held-"));
  expect(records).toHaveLength(1);
  const file = join(common, records[0]!);
  const receipt = readFileSync(file, "utf8");
  const refs = () => linked.git("ls-remote", "--refs", "origin");
  const refused = async () => expect((await status()).ok).toBeFalse();
  const delivered = pr.headRefOid;
  const baseline = { kind: "held-status", hold: true, group: "A", prNumber: pr.number, originalReviewedHead: delivered,
    deliveredHead: delivered, currentHead: delivered, advanced: false };
  expect(await status()).toMatchObject({ ok: true, value: { ...baseline, review: "approved", state: "green" } });
  writeFileSync(file, receipt.replace(delivered, "0".repeat(40)));
  await refused();
  writeFileSync(file, receipt);
  expect(refs()).toBe(original);

  function evidence(head: string, review: "APPROVED" | "REVIEW_REQUIRED", reviewedHead?: string, running = false) {
    const row = { ...pr, headRefOid: head, reviewDecision: review };
    const body = heldResponse({ ...row, review: review === "APPROVED" ? "approved" : "none", reviewedHead });
    const current = body.data.repository.pullRequest;
    current.reviewDecision = review;
    if (running) Object.assign(current.commits.nodes[0]!.commit.statusCheckRollup.contexts.nodes[0]!,
      { status: "IN_PROGRESS", conclusion: null });
    writeFileSync(join(home, "pr-list.json"), JSON.stringify([row]));
    writeFileSync(join(home, "pr-current.json"), JSON.stringify(body));
    return body;
  }
  evidence(delivered, "REVIEW_REQUIRED", undefined, true);
  expect(await status()).toMatchObject({ ok: true, value: { ...baseline, review: "review-required", state: "waiting" } });
  linked.write("subsequent.ts", "ready");
  linked.commitAll("Separate development advances the held head");
  const newer = linked.git("rev-parse", "HEAD");
  evidence(newer, "APPROVED", delivered);
  await refused();
  linked.git("push", "-q", "origin", pr.headRefName);
  const published = refs();
  const advanced = { ...baseline, currentHead: newer, advanced: true };
  expect(await status()).toMatchObject({ ok: true, value: { ...advanced, review: "unknown", reviewedHead: null } });
  const green = { ...advanced, review: "approved", reviewedHead: newer, state: "green" };
  const fixed = evidence(newer, "APPROVED", newer);
  const current = fixed.data.repository.pullRequest;
  current.reviewThreads = page([thread("current", false), thread("obsolete", false, true), thread("done", true)]);
  current.mergeStateStatus = "BLOCKED";
  const update = () => writeFileSync(join(home, "pr-current.json"), JSON.stringify(fixed));
  update();
  expect(await status()).toMatchObject({ ok: true, value: { ...green, holdLabel: false, mergeStateStatus: "BLOCKED",
    reviewThreads: { total: 3, unresolved: 2, outdatedUnresolved: 1 }, message: expect.stringContaining("2 review threads remain unresolved") } });
  current.reviewThreads.pageInfo.hasNextPage = true;
  update();
  await refused();
  current.reviewThreads = page([thread("current", true), thread("obsolete", true, true), thread("done", true)]);
  current.mergeStateStatus = "CLEAN";
  const labels = [{ name: "Hold-For-Review" }];
  current.labels = page(labels);
  writeFileSync(join(home, "pr-list.json"), JSON.stringify([{ ...pr, headRefOid: newer, reviewDecision: "APPROVED", labels }]));
  update();
  expect(await status()).toMatchObject({ ok: true, value: { ...green, holdLabel: true, reviewThreads: { unresolved: 0 },
    message: expect.stringContaining("hold-for-review label") } });
  evidence(newer, "APPROVED", newer);
  expect(await status()).toMatchObject({ ok: true, value: { ...green, holdLabel: false, reviewThreads: { unresolved: 0 } } });
  expect(refs()).toBe(published);
  linked.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\nowner: Other\n---\n");
  linked.commitAll("Separate development transfers ownership");
  linked.git("push", "-q", "origin", pr.headRefName);
  evidence(linked.git("rev-parse", "HEAD"), "APPROVED");
  await refused();
  const old = linked.git("rev-parse", "HEAD");
  const sibling = linked.git("commit-tree", delivered + "^{tree}", "-p", pr.baseRefOid, "-m", "Unrelated PR with the same files");
  const ref = "refs/heads/" + pr.headRefName;
  linked.git("read-tree", "-m", "-u", old, sibling);
  linked.git("update-ref", ref, sibling, old);
  linked.git("--git-dir", pr.origin, "fetch", "-q", "--no-write-fetch-head", linked.dir, sibling);
  linked.git("--git-dir", pr.origin, "update-ref", ref, sibling, old);
  evidence(sibling, "APPROVED");
  await refused();
  expect(readFileSync(file, "utf8")).toBe(receipt);
  expect(linked.git("status", "--porcelain")).toBe("");
  expect(readdirSync(join(common, "spec-board")).some(path => path.startsWith("entry-"))).toBeFalse();
}
