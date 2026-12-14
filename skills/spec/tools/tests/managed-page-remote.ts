import { expect } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { readOriginClaims } from "../claims/remote-read";
import { managedBoard } from "../commands/managed-board";
import type { AsyncRunner, Runner } from "../core/run";
import { loadManagedPage } from "../page/managed";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import type { TestRepo } from "./git-repo";
import { claude, pageWriter } from "./managed-page";
import { PAGE_NOW } from "./page-fixture";
import { claimant, claimDocument, runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

export async function checkManagedPage(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner) {
  const cwd = realpathSync(repo.dir);
  const holder = { host: hostname(), user: "spec-tests" };
  const read = () => loadRuntimeBoardInputs(cwd, { local: false }, {
    runner, asyncRunner: cannedGh(asyncRunner, [[["gh"], { stdout: "[]" }]]),
    legacySource: claude.source,
    remote: { holder, read: readOriginClaims(runner), legacySource: () => claude.source },
    readers: [claimant, claude].map(({ source }) => ({ source, read: async () => ({
      coverage: [{ source, state: "complete" }],
      sessions: source.runtime === "codex" ? [runtimeSession(claimant, { cwd })] : [],
    }) })),
  }, PAGE_NOW);
  const { generation, deps } = pageWriter(cwd, repo, runner, read);
  const registered = await managedBoard(cwd, { action: "register", mode: "execute", spec: "alpha", generation }, deps);
  if (!registered.ok || registered.value.kind !== "registered") throw Error(JSON.stringify(registered));
  const claim = claimDocument({ phase: "2", workspace: cwd });
  repo.write(".git/spec-board/claims/alpha#2.json", JSON.stringify(claim.record));
  const queue = outboxDir(join(cwd, ".git"));
  queueIntent(queue, { command: "field", session: "pending", args: { spec: "alpha", key: "owner", value: "Alex" } }, PAGE_NOW);
  const queued = listOutbox(queue);
  const refs = repo.git("ls-remote", "origin");
  const result = await loadManagedPage(cwd, { generation }, deps);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.tip).toBe(registered.value.sha);
  expect(result.value.sessions).toMatchObject([{ person: holder.user, spec: "alpha", phase: "2" }]);
  expect(result.value.board.footer.observation).toContain("1 pending board change on this machine");
  expect(listOutbox(queue)).toEqual(queued);
  expect(repo.git("ls-remote", "origin")).toBe(refs);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(existsSync(join(cwd, ".git/spec-board/page"))).toBeFalse();
}
