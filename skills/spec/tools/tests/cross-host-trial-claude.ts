import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { runClaudePairedConfirm, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import { runActiveClaudeHandoff, type ActiveHandoffAuthority } from "../runtime/claude/paired-handoff";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { InstalledCyclePort } from "../runtime/codex/installed-cycle";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { legacyClaudeRef } from "../sessions/own";

type Decision = Extract<Awaited<ReturnType<ActiveHandoffAuthority["authorize"]>>, { ok: true }>["value"];
type StageB = Decision["stageB"];
export interface ClaudeStep {
  action: "sync-preview" | "sync" | "resume" | "confirm" | "file-note" | "handoff" | "publish";
  generation: string;
  session: string;
  assets: CandidateAssets;
  note?: string;
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

async function run({ action, generation, session, assets, note }: ClaudeStep) {
  const cwd = process.cwd();
  const home = homedir();
  assert.equal(assets.root, join(home, "claude-package"));
  assert.equal(realpathSync(join(import.meta.dir, "../../../..")), assets.root);
  const request = await Bun.stdin.text();
  const git = gitAt(cwd, systemRunner);
  assert.equal(realpathSync(unwrap(git.out(["remote", "get-url", "origin"]))), join(cwd, "../origin.git"));
  const own = legacyClaudeRef(session);
  const phase = { spec: "alpha", phase: "1" };
  const path = join(home, "stage-b.json");
  const base = { request, cwd, generation };
  if (action === "sync-preview" || action === "sync") {
    const init = { type: "system", subtype: "init", session_id: session, cwd, uuid: "load-" + session,
      plugins: [{ name: "spec-driven", source: "spec-driven@spec-driven-marketplace", path: assets.root, version: assets.version }] };
    const read: InstalledCyclePort["read"] = async (dir, source) => {
      assert.equal(dir, cwd);
      const kind = "claude-init";
      const sessions = source.runtime === "codex" ? [] : [{
        ref: own, cwd, active: { kind, uuid: init.uuid } as const,
        receipts: [{ kind, ref: own, cwd, init, assetsAtLoad: assets } as const],
      }];
      return { ok: true, value: { source, cwd, state: "complete", sessions } };
    };
    const { runInstalledCycle } = await import("../runtime/codex/installed-cycle");
    const target = { ...phase, docs: "main", defaultBranch: "main", branch: "feat/alpha", head: unwrap(git.out(["rev-parse", "HEAD"])) } as const;
    const selection = { cwd, generation, target, shared: true, expectedOwn: own, executionPath: assets.root,
      revision: assets.revision, args: [request] } as const;
    const port: InstalledCyclePort = { read, async authorize(scope) {
      assert.equal(scope.priorTurn, action === "sync" ? "sync-preview" : undefined);
      return { ok: true, value: { scope, turn: action, approved: true, restarted: true,
        ...(scope.priorTurn && { completed: scope.priorTurn }) } };
    } };
    const pin = join(home, "sync.json");
    if (action === "sync-preview") {
      const result = await runInstalledCycle({ ...selection, action: "resume" }, port);
      if (!result.ok) throw Error(result.reason);
      const preview = result.value;
      assert(preview.kind === "orientation" && preview.syncReceipt);
      writeFileSync(pin, JSON.stringify(preview.syncReceipt));
      return preview;
    }
    const result = await runInstalledCycle({ ...selection, action, confirmed: true,
      syncReceipt: JSON.parse(readFileSync(pin, "utf8")) }, port);
    if (!result.ok) throw Error(result.reason);
    const synced = result.value;
    assert(synced.kind === "reorient");
    return synced;
  }

  assert.deepEqual(Bun.argv.slice(1), [join(assets.root, "skills/spec/tools/spec.ts"), "context", "-"]);
  if (action === "resume" || action === "confirm") {
    let pickup: StageB["pickup"] | undefined;
    const authority: ClaudePickupAuthority = { async read(scope) {
      assert.equal(scope.action, action);
      assert.deepEqual(scope.receipt.ref, own);
      if (scope.action === "resume") return { ok: true, value: { scope, kind: "orientation", turn: "orientation" } };
      pickup = { scope, kind: "confirmed-resume", turn: "confirmation", completed: "orientation", approved: true, unanswered: false };
      return { ok: true, value: pickup };
    } };
    const result = unwrap(await runClaudePairedConfirm({ ...base, action }, authority));
    if (result.kind === "ready") {
      assert(pickup);
      const orientation = readFileSync(unwrap(entryFile(git, own, phase)) + ".claude", "utf8");
      writeFileSync(path, JSON.stringify({ pickup, orientation, receipt: result.receipt } satisfies StageB));
    }
    return result;
  }

  const stageB: StageB = JSON.parse(readFileSync(path, "utf8"));
  const authority: ActiveHandoffAuthority = { async authorize(scope) {
    assert.equal(scope.selectionId, scope.caller.selectionId);
    assert.equal(scope.action, action);
    assert.equal(scope.note, note);
    assert.deepEqual(scope.caller.ref, own);
    return { ok: true, value: { stageB, scope, approved: true, unanswered: false, turn: action } };
  } };
  assert(note);
  const input = { ...base, receipt: stageB.receipt };
  const step = action === "handoff" ? { ...input, action } as const : { ...input, action, note } as const;
  const sent = await runActiveClaudeHandoff(step, authority);
  if (!sent.ok) throw Error(sent.reason);
  const result = sent.value;
  if (action === "file-note") assert.equal(result, true);
  else assert(result !== true && result.kind === "unopened" && result.branch === "feat/alpha");
  return result;
}

export type ClaudeResult = Awaited<ReturnType<typeof run>>;
assert(process.env.TRIAL_STEP && process.env.GIT_ALLOW_PROTOCOL === "file" && process.env.GIT_CONFIG_GLOBAL === "/dev/null");
console.log(JSON.stringify(await run(JSON.parse(process.env.TRIAL_STEP))));
process.exit(0);
