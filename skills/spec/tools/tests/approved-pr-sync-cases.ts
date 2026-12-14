import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeManagedPrSync, type PrSyncDeps, type PrSyncRequest, type PrEvidence } from "../commands/managed-pr-sync";
import { gitAt } from "../core/git";
import type { PrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { sendApprovedPr, type PrApproval } from "../plan/pr-sync-send";
import { outboxDir } from "../record/outbox";
import type { FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { check } from "./pr-factories";
import { prDoc } from "./record-factories";

interface Setup {
  dir: string;
  checkout: FakeCheckout;
  request: PrSyncRequest;
  deps: PrSyncDeps;
  evidence: PrEvidence;
}

const other = "c".repeat(40);

function approved({ dir, checkout, request, deps, evidence }: Setup, overrides: Partial<PrDoc> = {}) {
  const { record } = checkout;
  const path = prDocPath(request.spec, request.group);
  const linked = { ...prDoc({ state: "open", number: request.number, headRefOid: request.headRefOid }),
    extension: { preserve: true }, ...overrides };
  const tip = seedRecord(record, { [path]: linked });
  const proposal = { request, tip, evidence, next: "green" as const };
  const board = checkout.seams.recordPorts?.(gitAt(dir, checkout.runner));
  if (!board) throw Error("missing fake board");
  const calls = { approvals: 0, pushes: 0 };
  board.port = {
    ...record,
    commit: (...args) => record.commit(...args),
    push(commit, lease) {
      calls.pushes++;
      return record.push(commit, lease);
    },
  };
  const ports: Parameters<typeof sendApprovedPr>[2] = {
    ...deps, board, write: writeManagedPrSync, pending: () => 0,
    async authorize() {
      calls.approvals++;
      return { ok: true, value: true };
    },
  };
  return { send: () => sendApprovedPr(dir, proposal, ports), ports, proposal, calls, path, record, linked, tip };
}

export function approvedPrSyncCases(setup: () => Setup) {
  test("approved status cannot replace a different linked head", async () => {
    const { send, record, tip, calls } = approved(setup(), { headRefOid: other });
    expect((await send()).ok).toBeFalse();
    expect(record.tip).toBe(tip);
    expect(calls).toEqual({ approvals: 0, pushes: 0 });
  });

  test("only the linked status changes, preserving extensions", async () => {
    const { send, record, path, linked, calls } = approved(setup());
    expect(await send()).toMatchObject({ ok: true, value: { kind: "landed" } });
    expect(docOf(record, path)).toEqual({ ...linked, state: "green" });
    expect(calls).toEqual({ approvals: 1, pushes: 1 });
  });

  test("no replacement of a different number, branch, or closed link", async () => {
    const changes: Partial<PrDoc>[] = [{ number: 874 }, { branch: "other" }, { state: "closed" }, { mergedSha: other }];
    for (const change of changes) {
      const f = approved(setup(), change);
      expect((await f.send()).ok).toBeFalse();
      expect(f.calls.pushes).toBe(0);
    }
  });

  test("complete closed evidence cannot authorize maintenance", async () => {
    const f = approved(setup());
    const { evidence } = f.proposal;
    evidence.view = { ...evidence.view, state: "CLOSED", closedAt: "2026-12-10T00:00:00Z" };
    f.ports.readPr = () => ({ ok: true, value: evidence });
    expect((await f.send()).ok).toBeFalse();
    expect(f.calls).toEqual({ approvals: 0, pushes: 0 });
  });

  approvalFailures(setup);
  publicationRaces(setup);

  finalCheck(setup);
}

function finalCheck(setup: () => Setup) {
  test("the final record port rejects drift after the managed handler has checked the PR", async () => {
    const f = approved(setup());
    let committed = false;
    let checks = 0;
    f.ports.board.port.commit = (...args) => {
      committed = true;
      return f.record.commit(...args);
    };
    f.ports.readPr = () => {
      const value = structuredClone(f.proposal.evidence);
      if (committed && ++checks > 1) value.view.headRefOid = other;
      return { ok: true, value };
    };
    expect((await f.send()).ok).toBeFalse();
    expect(checks).toBe(2);
    expect(f.calls.pushes).toBe(0);
    expect(f.record.tip).toBe(f.tip);
  });
}

function approvalFailures(setup: () => Setup) {
  test("a PR that closes after approval is refused before writing", async () => {
    const f = approved(setup());
    const live = structuredClone(f.proposal.evidence);
    f.ports.readPr = () => ({ ok: true, value: live });
    f.ports.authorize = async () => {
      live.view.state = "CLOSED";
      live.view.closedAt = "2026-12-12T01:00:00Z";
      return { ok: true, value: true };
    };
    expect((await f.send()).ok).toBeFalse();
    expect(f.record.fetches).toBe(0);
    expect(f.calls.pushes).toBe(0);
  });

  test("decline and a mutated approval both stop before the writer", async () => {
    const f = approved(setup());
    f.ports.authorize = async () => ({ ok: false, reason: "no" });
    expect((await f.send()).ok).toBeFalse();
    f.ports.authorize = async (scope: PrApproval) => {
      scope.request.headRefOid = other;
      return { ok: true, value: true };
    };
    expect((await f.send()).ok).toBeFalse();
    expect(f.record.fetches).toBe(0);
    expect(f.calls.pushes).toBe(0);
  });

  test("pending or unreadable queue stops before approval", async () => {
    const f = approved(setup());
    for (const pending of [() => 2, () => null, () => { throw Error("busy"); }]) {
      f.ports.pending = pending;
      expect(await f.send()).toMatchObject({ ok: false, reason: expect.stringMatching(/pending/i) });
    }
    expect(f.calls).toEqual({ approvals: 0, pushes: 0 });
  });

  test("approved output must match the actual status change", async () => {
    const fixture = setup();
    const f = approved(fixture);
    const result = await sendApprovedPr(fixture.dir, { ...f.proposal, next: "draft" }, f.ports);
    expect(result.ok).toBeFalse();
    expect(f.calls).toEqual({ approvals: 1, pushes: 0 });
    expect(f.record.tip).toBe(f.tip);
  });
}

function publicationRaces(setup: () => Setup) {
  test("another board edit on push invalidates approval across automatic retry", async () => {
    const f = approved(setup());
    let competing = "";
    f.record.racerBeforeNextPush = () => { competing = seedRecord(f.record, { "unrelated.json": { kept: true } }); };
    expect((await f.send()).ok).toBeFalse();
    expect(f.calls.pushes).toBe(1);
    expect(f.record.tip).toBe(competing);
    expect(docOf(f.record, f.path)).toEqual(f.linked);
  });

  test("a different head or check with the same verdict after commit blocks the push", async () => {
    for (const patch of [{ headRefOid: other }, { checks: [check({ name: "replacement" })] }]) {
      const f = approved(setup());
      const live = structuredClone(f.proposal.evidence);
      f.ports.readPr = () => ({ ok: true, value: live });
      f.ports.board.port.commit = (...args) => {
        Object.assign(live.view, patch);
        return f.record.commit(...args);
      };
      expect((await f.send()).ok).toBeFalse();
      expect(live.view).toMatchObject(patch);
      expect(f.calls.pushes).toBe(0);
      expect(f.record.tip).toBe(f.tip);
    }
  });

  test("a queue entry arriving after commit remains intact and blocks publication", async () => {
    const fixture = setup();
    const f = approved(fixture);
    const queue = outboxDir(join(fixture.dir, ".git"));
    mkdirSync(queue, { recursive: true });
    const file = join(queue, "1.json");
    f.ports.board.port.commit = (...args) => {
      writeFileSync(file, "pending");
      return f.record.commit(...args);
    };
    f.ports.pending = () => readdirSync(queue).length;
    try {
      expect(await f.send()).toMatchObject({ ok: false, reason: expect.stringContaining("Pending changes: 1") });
      expect(readFileSync(file, "utf8")).toBe("pending");
      expect(f.calls.pushes).toBe(0);
      expect(f.record.tip).toBe(f.tip);
    } finally { if (existsSync(file)) unlinkSync(file); }
  });
}
