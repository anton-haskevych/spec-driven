import { expect } from "bun:test";
import { renameSync } from "node:fs";
import { loadBoardInputs, loadRuntimeBoardInputs, type BoardRunners } from "../board/load";
import { buildBoard } from "../board/lanes";
import { renderBoard } from "../board/render";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { openUpkeep } from "../sync/keep-current";
import { valueOf } from "./hub-fixture";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo } from "./git-repo";
import { cannedGh } from "./stub-runner";
import type { PrDoc } from "../plan/docs/pr-doc";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { RECORD_REF } from "../record/layout";
import { FIELD_COMMAND, type FieldIntent } from "../plan/ops/field";
import { saveUnsent } from "./unsent-fixture";
import { waitingHere } from "../record/changes-here";
import { prDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";

// What would ask the remote. A board asks nothing, whatever is queued.
const REMOTE = ["ls-remote", "fetch", "push", "commit-tree", "gh"];

// Both loaders, from the hub alone.
async function observe(dir: string, now: Date) {
  const asked: string[] = [];
  const watch = (argv: readonly string[]) => { if (REMOTE.some((word) => argv.slice(0, 6).includes(word))) asked.push(argv.join(" ")); };
  const runner: Runner = { run: (argv, options) => { watch(argv); return isolatedRunner.run(argv, options); } };
  const asyncRunner: BoardRunners["asyncRunner"] = { run: (argv, options) => { watch(argv); return isolatedAsyncRunner.run(argv, options); } };
  const result = await loadBoardInputs(dir, { local: false, readNow: "own" }, { claudeHome: "/no/claude/home", runner, asyncRunner }, now);
  const runtime = await loadRuntimeBoardInputs(dir, { local: false }, { runner, asyncRunner, readers: [] }, now);
  if (!result.ok || !runtime.ok) throw new Error(JSON.stringify([result, runtime]));
  expect(asked).toEqual([]);
  expect(runtime.value.prDocs).toEqual(result.value.prDocs);
  expect(runtime.value.prLinks).toEqual(result.value.prLinks);
  return result.value;
}

async function mergedPrRounds(repo: TestRepo) {
  const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
  if (!port) throw new Error("no origin");
  const upgraded = await writeRecord(port, () => ({ ops: [{ op: "update", path: specDocPath("alpha"), patch: { layout: 2 } }, { op: "create", path: prDocPath("alpha", "default"), doc: { group: "default", branch: "feat/alpha", state: "not-opened" } }] }), { validate: validateRecordDoc });
  expect(upgraded.kind).toBe("landed");
  const merged = { number: 50, headRefName: "feat/alpha", headRefOid: "abc123", state: "MERGED", mergedAt: "2026-11-12T08:00:00Z", mergeCommit: { oid: "fff999" }, url: "u" };
  const github = cannedGh(isolatedAsyncRunner, [
    [["gh", "pr", "list", "--state", "open"], { stdout: "[]" }],
    [["gh", "pr", "list", "--state", "all"], { stdout: JSON.stringify([merged]) }],
  ]);
  // A write is stamped with the real time.
  let now = Date.now();
  const round = async (asyncRunner = github, rest: { writes?: false } = {}) => {
    now += 61_000;
    const isNew = await bringUpToDate(repo.dir, { runner: isolatedRunner, asyncRunner }, { now: () => now, pulls: 0, ...rest });
    // The process that a round starts.
    const upkeep = valueOf(openUpkeep(repo.dir, isolatedRunner, asyncRunner, () => now));
    if (rest.writes !== false) await upkeep.settle();
    upkeep.close();
    return isNew;
  };
  return { round, github, time: () => now };
}

export async function checkJoinedBoardReads(repo: TestRepo) {
  const { round, github, time } = await mergedPrRounds(repo);
  const expected: PrDoc = { group: "default", branch: "feat/alpha", state: "merged", number: 50, headRefOid: "abc123", mergedSha: "fff999", mergedAt: "2026-11-12" };
  const recordTip = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
  const tip = recordTip();
  const git = gitAt(repo.dir, isolatedRunner);
  const intent: FieldIntent = { spec: "alpha", key: "owner", value: "Anton" };
  saveUnsent(git, { command: FIELD_COMMAND, args: intent });
  const saved = waitingHere(git);
  expect(await round(github, { writes: false })).toBeTrue();
  const observed = await observe(repo.dir, new Date(time() + 4_000));
  expect(observed.base).toMatchObject({ fetch: { ok: true }, readAt: new Date(time()).toISOString() });
  expect(renderBoard(buildBoard(observed, new Date(time() + 4_000))).split("\n")[0], "its age is told only after a look that failed").not.toContain("ago");
  expect(observed.prDocs.get("alpha")).toEqual([expected]);
  expect(observed.prLinks.get("alpha")).toEqual([50]);
  expect(observed.plans.prs("alpha")?.[0]?.state).toBe("not-opened");
  expect(observed.plans.pending).toBe(1);
  expect(observed.plans.fields("alpha")?.owner).toBe("Anton");
  expect(waitingHere(git)).toEqual(saved);
  expect(recordTip()).toBe(tip);

  await round();
  expect(JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${prDocPath("alpha", "default")}`))).toEqual(expected);
  const written = recordTip();
  expect((await observe(repo.dir, new Date(time()))).plans.prs("alpha")).toEqual([expected]);
  await round();
  expect(recordTip()).toBe(written);
  // GitHub is down: the board stays current, and the PRs say from when they are.
  const cutOff = cannedGh(isolatedAsyncRunner, [[["gh"], { code: 1, stderr: "offline" }]]);
  await round(cutOff);
  const cut = await observe(repo.dir, new Date(time()));
  expect(cut.plans.record).toMatchObject({ kind: "read", live: true });
  expect(cut.prs).toMatchObject({ ok: true });
  expect(cut.prsNote).toContain("GitHub doesn't answer (offline)");

  renameSync(repo.origin, `${repo.origin}-away`);
  expect(await round(cutOff)).toBeFalse();
  const cached = await observe(repo.dir, new Date(time()));
  expect(cached.plans.record).toMatchObject({ kind: "read", live: false });
  expect(cached.base.fetch).toMatchObject({ ok: false });
  expect(cached.prDocs.get("alpha")).toEqual([expected]);
  expect(waitingHere(git)).toEqual(saved);
}
