import { expect } from "bun:test";
import { readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { EntryReceipt } from "../runtime/codex/entry-success";
import { managedEdit } from "../runtime/codex/managed-edit";
import type { ManagedEntryResult } from "../runtime/codex/managed-entry";
import { successFile, type EntryOperation } from "../runtime/codex/managed-entry-intent";
import type { EditDeps } from "../runtime/managed-edit";

type Ready = Extract<Extract<ManagedEntryResult, { ok: true }>["value"], { kind: "ready" }>;

export async function receiptChecks(cwd: string, operation: EntryOperation, entry: Ready, deps: EditDeps) {
  const op: EntryOperation = JSON.parse(JSON.stringify(operation));
  const json = JSON.stringify(entry.receipt);
  const receipt: EntryReceipt = JSON.parse(json);
  const path = successFile(entry.intent.file);
  const proof = readFileSync(path, "utf8");
  for (const secret of [entry.note, entry.pack, entry.entry, entry.intent.file, entry.intent.text, cwd]) {
    if (secret) expect(json + proof).not.toContain(secret);
  }
  let edits = 0;
  const effect = () => { edits++; return { ok: true, value: true } as const; };
  const refuse = async (input: EntryReceipt | ManagedEntryResult, changed = op, actor = deps) => {
    const result = await managedEdit(cwd, changed, input, actor, effect);
    expect(result.ok).toBeFalse();
    expect(edits).toBe(0);
  };
  await refuse({ ...receipt, claim: "b".repeat(64) });
  await refuse({ ...receipt, registration: { kind: "skipped", reason: "board-off" } });
  await refuse(receipt, { ...op, generation: crypto.randomUUID() });
  await refuse(receipt, op, { ...deps, holder: { ...deps.holder, host: "peer" } });
  if (op.action === "confirm")
    await refuse(receipt, { ...op, confirmation: { ...op.confirmation, main: "a".repeat(40) } });
  const direct = { ok: true, value: entry } as const;
  await refuse({ ok: true, value: { ...entry, expected: {} } });
  rmSync(path);
  await refuse(receipt);
  await refuse(direct);
  symlinkSync(entry.intent.file, path);
  await refuse(receipt);
  rmSync(path);
  writeFileSync(path, proof);
  const foreign = '{"schema":2}';
  await refuse(receipt, op, { ...deps, read: async () => {
    const state = await deps.read();
    writeFileSync(path, foreign);
    return state;
  } });
  expect(readFileSync(path, "utf8")).toBe(foreign);
  expect(readFileSync(entry.intent.file, "utf8")).toBe(entry.intent.text);
  writeFileSync(path, proof);
  const result = await managedEdit(cwd, op, receipt, deps, ({ previous }) => {
    expect(previous).toBe(entry.note);
    return effect();
  });
  if (!result.ok) throw Error(result.reason);
  expect(edits).toBe(1);
  return receipt;
}
