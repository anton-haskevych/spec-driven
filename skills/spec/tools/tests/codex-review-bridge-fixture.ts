import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { pendingPickup, pickupFile } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { runReviewBridge, type ReviewBridgePorts } from "../runtime/codex/review-bridge";
import { planningRefusal } from "../runtime/planning";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { panelFixture } from "./codex-reviewer-receipts-fixture";
import type { TestRepo } from "./git-repo";
import { createTree } from "./tree";

export async function checkReviewBridge(repo: TestRepo, isolatedRunner: CodexEntryDeps["runner"], loseReport = false) {
  const tree = createTree();
  try {
    const fixture = await panelFixture(tree, true);
    const copy = repo.clone(loseReport ? "review-bridge-lost" : "review-bridge");
    const cwd = realpathSync(copy.dir);
    const dir = "docs/specs/checkout/";
    const previous = dir + "reviews/2026-12-01-initial.md";
    copy.write(dir + "CLAUDE.md", "---\nstatus: active\ncreated: a\nupdated: b\n---\n# Checkout\n");
    copy.write(dir + "ledger/INDEX.md", "# Ledger Index (layout v1)\n");
    copy.write(dir + "progress.md", "- [ ] Phase 1 — Total → `phases/phase-1-total.md`\n");
    copy.write(dir + "phases/phase-1-total.md", "---\nneeds: []\n---\n## Deliverables\n- [ ] Compute total\n");
    copy.write(previous, "Prior findings\n");
    copy.write(".claude/agents/integration-architect.md", "Trace checkout totals.");
    copy.commitAll("review base");
    const base = copy.git("rev-parse", "HEAD");
    const refs = repo.git("--git-dir", repo.origin, "show-ref");
    const { root } = fixture.panel.pickup;
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const threads: Record<string, ReturnType<typeof nativeThread>> = { author: nativeThread("author", cwd) };
    for (const row of fixture.threads.values()) row.thread.cwd = cwd;
    const request: ProbeRpc["request"] = async (method, params) => {
      if (method === "thread/start") {
        threads.owner = fixture.threads.get("owner")!;
        return { ok: true, value: { cwd, ...threads.owner } };
      }
      if (method === "turn/start") {
        fixture.rows.get("owner")![0]!.item.content = params.input;
        return { ok: true, value: { turn: { id: "review", status: "inProgress" } } };
      }
      if (method === "thread/read" || method === "thread/turns/list" || method === "thread/items/list")
        return fixture.reads.request(method, params);
      throw Error("unexpected review RPC");
    };
    const deps: CodexEntryDeps = {
      env: { CODEX_THREAD_ID: "author" }, runner: isolatedRunner, assets: assets.value, checkPlanning: planningRefusal,
      now: () => "2026-12-11T12:00:00Z", observe: fixtureObserver(threads, []),
      connectReview: async () => ({ ok: true, value: { close() {}, request } }),
    };
    const entry: CodexEntryRequest = { request: { mode: "review", name: "checkout" }, cwd, legacyProjectDir: repo.dir,
      revision: assets.value.revision, skill: join(root, "skills/spec/SKILL.md") };
    const launched = await runCodexEntry({ ...entry, continueAt: base }, deps);
    if (!launched.ok) throw Error(launched.reason);
    const incoming = { ...deps, env: { CODEX_THREAD_ID: "owner" } };
    const entered = await runCodexEntry(entry, incoming);
    if (!entered.ok) throw Error(entered.reason);
    const file = pickupFile(cwd, isolatedRunner);
    const reservation = pendingPickup(file);
    const calls: string[] = [];
    let missing = "";
    let draft = fixture.record;
    const ports: ReviewBridgePorts = {
      async capacity() { return 5; },
      async delegate({ task_name, message }) {
        const role = task_name.replaceAll("_", "-");
        calls.push(role);
        if (role === missing) return { status: "missing" };
        if (role.startsWith("council-")) return {
          session: { ...fixture.panel.owner, id: role }, turn: "turn-" + role, status: "reported", text: "Council report",
        };
        const seat = fixture.seats.find(s => s.role === role);
        if (!seat?.delegate) throw Error("unexpected specialist");
        if (role === "integration-architect") expect(message).toContain(".claude/agents/integration-architect.md");
        const { session, turn } = seat.delegate;
        const rows = fixture.rows.get(session.id)!;
        rows[0]!.item.content = [{ type: "text", text: message }];
        return { session, turn, status: "reported", text: String(rows[1]!.item.text) };
      },
      async verifyCouncil() {
        calls.push("verify");
        return { ok: true, value: { phaseTable: "1 Total", graph: "checkout", ledgerPaths: [], playbooks: "", lessons: "" } };
      },
      async synthesize() {
        calls.push("draft");
        return { ok: true, value: draft };
      },
      async commit(record, head) {
        calls.push("commit");
        expect(head).toBe(base);
        copy.write(dir + record.path, record.text);
        copy.commitAll("review");
        fixture.calls.length = 0;
        if (loseReport) fixture.rows.get("e")!.pop();
        return { ok: true, value: copy.git("rev-parse", "HEAD") };
      },
    };
    if (loseReport) {
      const result = await runReviewBridge(entry, incoming, ports);
      expect(result.ok).toBeFalse();
      expect(calls.filter(call => call === "commit")).toHaveLength(1);
      expect(fixture.calls).toContain("thread/items/list e");
      expect(pendingPickup(file)).toEqual(reservation);
      expect(copy.git("rev-parse", "HEAD^")).toBe(base);
      expect(copy.git("status", "--porcelain")).toBe("");
      expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(refs);
      return;
    }
    const preserved = () => {
      expect(copy.git("rev-parse", "HEAD")).toBe(base);
      expect(copy.git("status", "--porcelain")).toBe("");
      expect(pendingPickup(file)).toEqual(reservation);
      expect(calls).not.toContain("commit");
    };
    expect((await runReviewBridge(entry, deps, ports)).ok).toBeFalse();
    threads.other = nativeThread("other", cwd);
    expect((await runReviewBridge(entry, incoming, ports)).ok).toBeFalse();
    delete threads.other;
    expect(calls).toEqual([]);
    for (missing of ["council-2", "principal-engineer"]) {
      calls.length = 0;
      const blocked = await runReviewBridge(entry, incoming, ports);
      expect(blocked.ok).toBeFalse();
      expect(blocked.seats).toContainEqual(expect.objectContaining({ role: missing, status: "missing" }));
      expect(calls).not.toContain(missing === "council-2" ? "verify" : "draft");
      preserved();
    }
    missing = "";
    calls.length = 0;
    const undecided = await runReviewBridge(entry, incoming, {
      ...ports, async verifyCouncil() { return { ok: false, reason: "Wait for the user's decision." }; },
    });
    expect(undecided.ok).toBeFalse();
    expect(calls).not.toContain("principal-engineer");
    preserved();
    draft = { ...draft, text: draft.text.replace("| rethink |", "| failed |") };
    expect((await runReviewBridge(entry, incoming, ports)).ok).toBeFalse();
    expect(calls).toContain("draft");
    preserved();
    draft = fixture.record;
    const reply = fixture.rows.get("b")![1]!.item;
    const original = reply.text;
    reply.text = String(original).replace("verdict: rethink", "verdict: sound");
    expect((await runReviewBridge(entry, incoming, ports)).ok).toBeFalse();
    preserved();
    reply.text = original;
    calls.length = 0;
    const result = await runReviewBridge(entry, incoming, ports);
    if (!result.ok) throw Error(result.reason);
    expect(calls.indexOf("verify")).toBeLessThan(calls.indexOf("principal-engineer"));
    expect(calls.slice(-2)).toEqual(["draft", "commit"]);
    for (const id of "abcde") expect(fixture.calls).toContain("thread/items/list " + id);
    expect(result.value).toBe(copy.git("rev-parse", "HEAD"));
    expect(copy.git("rev-parse", "HEAD^")).toBe(base);
    expect(copy.git("show", "HEAD:" + previous)).toBe("Prior findings");
    expect(copy.git("show", "HEAD:" + dir + draft.path)).toBe(draft.text.trim());
    expect(copy.git("status", "--porcelain")).toBe("");
    expect(pendingPickup(file)).toBeUndefined();
    expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(refs);
  } finally { tree.cleanup(); }
}
