import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runPairedOwnership, runPairedWorkspace, type PairedOperationsPort } from "../runtime/codex/paired-operations";

const pin = { cwd: "/fixture", runtime: "codex", revision: "sha256:" + "0".repeat(64), expectedOwn: { source: LOCAL_CODEX, id: "initiator" } } as const;
const phase = { generation: "gen", spec: "checkout", phase: "2" };
const target = { generation: "gen", path: "/trees/checkout", branch: "feat/checkout", head: "a".repeat(40),
  base: { branch: "main", head: "a".repeat(40), url: "fixture" } };
const invalid = { ok: false, reason: expect.stringContaining("explicit authority") } as const;

function fixture() {
  const calls: string[] = [];
  const port: PairedOperationsPort = {
    async readHost() { calls.push("read"); throw Error("unexpected host read"); },
    async authorize() { calls.push("authorize"); return { ok: true, value: true }; },
  };
  return { calls, port };
}

test("protected operations need separate authority before discovering a writer", async () => {
  const { calls, port: { readHost } } = fixture();
  const operations = [
    { action: "activate", restarted: true }, { action: "rollback", generation: "gen" },
    { ...phase, action: "takeover", expected: {} },
  ] as const;
  for (const operation of operations) expect(await runPairedOwnership({ ...pin, operation }, { readHost })).toEqual(invalid);
  const operation = { ...target, action: "prune", evidence: "in origin/main" } as const;
  expect(await runPairedWorkspace({ ...pin, operation }, { readHost })).toEqual(invalid);
  expect(calls).toEqual([]);
});

test("unsupported actions cannot fall through to take, release, placement or removal", async () => {
  const { port, calls } = fixture();
  const claim = { ...phase, action: "take" } as const;
  const place = { ...target, action: "create" } as const;
  Object.assign(claim, { action: "steal" });
  Object.assign(place, { action: "delete" });
  expect(await runPairedOwnership({ ...pin, operation: claim }, port)).toEqual(invalid);
  expect(await runPairedWorkspace({ ...pin, operation: place }, port)).toEqual(invalid);
  expect(await runPairedOwnership({ ...pin, operation: { action: "activate", restarted: false } }, port)).toEqual(invalid);
  expect(await runPairedWorkspace({ ...pin, operation: { ...target, action: "prune", evidence: "" } }, port)).toEqual(invalid);
  expect(calls).toEqual([]);
});
