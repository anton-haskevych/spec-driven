import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { validateRecordDoc } from "../plan/kinds";
import { fieldPlan } from "../plan/ops/field";
import { flushOutbox, listOutbox, sendIntent } from "../record/outbox";
import { fakeRecord, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree } from "./tree";

test("a landed retry cannot retire a receipt with an unverifiable earlier link", async () => {
  const tree = createTree("record-decision-");
  try {
    const record = fakeRecord();
    seedRecord(record, joinedDocs("alpha", [phaseDoc()]));
    const sources = [claimant.source];
    const actor = { ref: claimant, host: hostname() };
    const args = { spec: "alpha", key: "owner", value: "Sam", expected: null } as const;
    const intent = { session: claimant.id, actor, command: "field", args };
    const runners = { field: () => fieldPlan(args) };
    const boardSession = { own: claimant, sources, verifyLease: () => ({ ok: true, value: true } as const) };
    const options = { boardSession, validate: validateRecordDoc };
    const push = record.push;
    let sends = 0;
    record.push = (sha, lease) => {
      if (++sends === 2) expect(push(sha, lease).kind).toBe("pushed");
      return { kind: "offline", reason: "reply lost" };
    };
    record.includesAttempt = (tip, sha, marker) => record.commits.get(sha)?.message.endsWith("\n\n" + marker)
      ? { ok: true, value: tip === sha } : { ok: false, reason: "unverified link" };
    const flush = () => flushOutbox(record, tree.root, runners, options);
    expect(await sendIntent(record, tree.root, intent, runners, options, new Date())).toMatchObject({ kind: "queued" });
    expect(await flush()).toMatchObject({ kind: "offline" });
    const tip = record.tip;
    const file = join(tree.root, "1.json");
    const original = readFileSync(file, "utf8");
    const entry = listOutbox(tree.root, sources)[0];
    if (!entry?.attempt?.previous) throw Error("missing retry receipt");
    entry.attempt.previous.unshift("b".repeat(40));
    const corrupted = JSON.stringify(entry);
    writeFileSync(file, corrupted);
    expect(await flush()).toMatchObject({ sent: 0, pending: 1 });
    expect(readFileSync(file, "utf8")).toBe(corrupted);
    writeFileSync(file, original);
    expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
    expect(record.tip).toBe(tip);
    expect(sends).toBe(2);
  } finally { tree.cleanup(); }
});


