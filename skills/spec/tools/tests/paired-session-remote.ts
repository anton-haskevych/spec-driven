import { expect } from "bun:test";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { planMemoryForSession } from "../plan/plan-version";
import { isPlainObject, serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedSession, type SessionOperation, type SessionScope } from "../runtime/codex/paired-session";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";

export async function pairedSessionChecks(repo: TestRepo, isolated: Runner) {
  const spec = "alpha";
  let race: (() => void) | undefined;
  const runner: Runner = { run(argv, options) {
    if (race && argv[1] === "push" && argv.at(-1)?.endsWith(":" + RECORD_REF)) {
      const move = race;
      race = undefined;
      move();
    }
    return isolated.run(argv, options);
  } };
  const { cwd, common, claudeRoot, generation, installations, caller, activity } = pairedFixture(repo, runner);
  const port = gitRecordPort(gitAt(cwd, isolated));
  if (!port) throw Error("missing record port");
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const doc = (path: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const upgrade = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  if (upgrade.kind !== "landed") throw Error(upgrade.kind);
  const claude = await caller("claude");
  const { originKey } = claude.base.expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const fromClaude: typeof runPairedSession = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-session.ts"))).runPairedSession;
  const approved: SessionScope[] = [];
  const target = { spec, generation };
  function session(host: typeof codex, run: typeof runPairedSession) {
    const send = (operation: SessionOperation, onApproval?: () => void) =>
      run(host.selection, operation, async scope => {
        approved.push(scope);
        onApproval?.();
        return { ok: true, value: true };
      }, { ...host.deps, memoryDir: repo.root });
    const notice = async () => {
      const before = tip();
      const result = await send({ ...target, action: "notice" });
      if (!result.ok) throw Error(result.reason);
      if (result.value.kind !== "notice") throw Error("missing plan receipt");
      expect(tip()).toBe(before);
      expect(result.value.actor).toEqual(host.actor);
      return result.value;
    };
    return { send, notice, path: sessionDocPath(host.actor.ref), memory: planMemoryForSession(host.actor.ref, repo.root) };
  }
  const first = session(claude, fromClaude);
  const second = session(codex, runPairedSession);
  const a = await first.notice();
  const b = await second.notice();
  const register = { ...target, action: "register", mode: "review", title: "Review alpha" } as const;
  expect((await first.send({ ...register, receipt: a.receipt })).ok).toBeTrue();
  expect((await second.send({ ...register, receipt: b.receipt, mode: "execute", title: "Build alpha" })).ok).toBeTrue();
  expect(doc(first.path)).toMatchObject({ ...claude.actor, mode: "review", planVersion: 1 });
  expect(doc(second.path)).toMatchObject({ ...codex.actor, mode: "execute", planVersion: 1 });
  const untouched = tip();
  const old = await second.notice();
  expect((await first.send({ ...target, action: "end", receipt: old.receipt })).ok).toBeFalse();
  const stamp = { ...target, action: "stamp", receipt: old.receipt } as const;
  expect((await second.send(stamp, () => { activity.codex = "resumed"; })).ok).toBeFalse();
  expect((await second.send(stamp)).ok).toBeFalse();
  activity.codex = old.receipt.selectionId;
  expect(tip()).toBe(untouched);
  const edit = PLAN_INTENTS.task.plan({ spec, action: "add", phase: "1", texts: ["Another task"] });
  const changed = await writeRecord(port, edit, { validate: validateRecordDoc });
  if (changed.kind !== "landed") throw Error(changed.kind);
  expect((await second.send(stamp)).ok).toBeFalse();
  expect(tip()).toBe(changed.tip);
  const seen = await second.notice();
  expect(seen.notice).toContain("v1 → v2");
  expect(seen.notice).toContain("1.2 added to phase 1");
  expect(second.memory.shown(spec)?.version).toBe(2);
  expect(first.memory.shown(spec)?.version).toBe(1);
  expect((await second.notice()).notice).toBeUndefined();
  expect((await first.notice()).notice).toBe(seen.notice);
  expect(await second.send({ ...stamp, receipt: seen.receipt })).toMatchObject({ ok: true, value: { kind: "stamped", actor: codex.actor } });
  expect(doc(second.path)).toMatchObject({ ...codex.actor, planVersion: 2, mode: "execute", title: "Build alpha" });
  const peer = doc(first.path);
  expect(peer).toMatchObject({ ...claude.actor, planVersion: 1 });
  const latest = await second.notice();
  const end = { ...target, action: "end", receipt: latest.receipt } as const;
  const earlier = doc(second.path);
  if (!isPlainObject(earlier)) throw Error("missing earlier session");
  const replacement = port.commit({ kind: "at", sha: tip() }, [
    { path: second.path, text: serializeDoc({ ...earlier, title: "Replacement" }) },
  ], "a newer registration");
  if (!replacement.ok) throw Error(replacement.reason);
  race = () => { expect(port.push(replacement.value, { kind: "at", sha: latest.sha })).toEqual({ kind: "pushed" }); };
  expect((await second.send(end)).ok).toBeFalse();
  expect(tip()).toBe(replacement.value);
  expect(doc(second.path)).toMatchObject({ title: "Replacement" });
  const refreshed = await second.notice();
  expect((await second.send({ ...end, receipt: refreshed.receipt })).ok).toBeTrue();
  expect(origin("ls-tree", RECORD_REF, "--", second.path)).toBe("");
  expect(doc(first.path)).toEqual(peer);
  const remaining = await first.notice();
  expect((await first.send({ ...end, receipt: remaining.receipt })).ok).toBeTrue();
  expect(origin("ls-tree", RECORD_REF, "--", first.path)).toBe("");
  expect(approved.at(-1)).toMatchObject({ common, cwd, own: claude.actor.ref, selectionId: activity.claude, operation: { action: "end" } });
  expect(seen.receipt.phaseVersions).toEqual([origin("rev-parse", RECORD_REF + ":" + phaseDocPath(spec, "1"))]);
  expect(listOutbox(outboxDir(common))).toBeEmpty();
}
