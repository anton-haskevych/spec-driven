import { expect } from "bun:test";
import { join } from "node:path";
import { MANAGED_SOURCE } from "../cards/intents";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { managedBoard } from "../commands/managed-board";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { validateRecordDoc } from "../plan/kinds";
import { blobVersion } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { bindBoardWriter } from "../runtime/codex/paired-board-writer";
import { runPairedCard, type CardScope, type PairedCard } from "../runtime/codex/paired-cards";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { sourceDoc } from "./record-factories";

export async function pairedCards(repo: TestRepo, runner: Runner) {
  const { cwd, common, caller, claudeRoot, generation, installations, activity, update } = pairedFixture(repo, runner);
  const claude = await caller("claude");
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const { originKey } = claude.base.expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const tools = join(claudeRoot, "skills/spec/tools");
  const fromClaude: typeof runPairedCard = (await import(join(tools, "runtime/codex/paired-cards.ts"))).runPairedCard;
  const claudeBoard: typeof managedBoard = (await import(join(tools, "commands/managed-board.ts"))).managedBoard;
  const claudeWriter: typeof bindBoardWriter = (await import(join(tools, "runtime/codex/paired-board-writer.ts"))).bindBoardWriter;
  const approved: CardScope[] = [];
  const approve = async (scope: CardScope) => {
    approved.push(scope);
    return { ok: true, value: true } as const;
  };
  const run = (host: typeof codex, op: PairedCard, authorize: Parameters<typeof runPairedCard>[2] = approve) =>
    (host === codex ? runPairedCard : fromClaude)(host.selection, op, authorize, host.deps);
  const sync = async (host: typeof codex) => {
    const bound = await (host === codex ? bindBoardWriter : claudeWriter)(host.selection, ["spec", "spec-update"], host.deps);
    if (!bound.ok) throw Error(bound.reason);
    return (host === codex ? managedBoard : claudeBoard)(cwd, { action: "sync", generation }, bound.bound);
  };
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const doc = (path: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const tip = () => origin("rev-parse", RECORD_REF);
  const card = cardDocPath("c1");
  const version = () => origin("rev-parse", RECORD_REF + ":" + card);
  const queue = () => listOutbox(outboxDir(common), installations.map(item => item.source));
  const backlog = "---\ntitle: Events\ntags: [schedule]\n---\nKeep all events.\n";
  const file = "docs/specs/_backlog/events.md";
  repo.write(file, backlog);
  const start = { action: "card-import", generation, slug: "events", expectedTip: null, backlogVersion: blobVersion(backlog) } as const;
  expect(await run(claude, start)).toMatchObject({ ok: true, attemptedBy: claude.actor, value: { kind: "landed" } });
  expect(doc(sourceDocPath("c1", "a"))).toMatchObject({ role: "origin", quote: "Keep all events.", actor: claude.actor, ref: file });
  const before = tip();
  const edit = { action: "card-update", generation, expectedTip: before, id: "c1", cardVersion: version(),
    fields: { status: "doing", priority: "p1", assignee: "Alex Lane" } } as const;
  activity.selected = update;
  expect((await run(codex, edit, async scope => {
    if (scope.operation.action === "card-update") scope.operation.fields.priority = "p0";
    return approve(scope);
  })).ok).toBeFalse();
  expect((await run(codex, { ...edit, fields: { assignee: "unknown" } })).ok).toBeFalse();
  activity.offline = true;
  expect((await run(codex, edit)).ok).toBeFalse();
  expect(queue()).toBeEmpty();
  activity.offline = false;
  expect(tip()).toBe(before);
  expect(await run(codex, edit)).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "landed" } });
  expect(approved.at(-1)).toMatchObject({ operation: edit, prior: { id: "c1", status: "open" }, own: codex.actor.ref });
  expect(doc(card)).toMatchObject(edit.fields);
  expect(doc(sessionDocPath(codex.actor.ref))).toMatchObject(codex.actor);
  expect((await run(claude, { ...edit, expectedTip: tip() })).ok).toBeFalse();
  const source = sourceDoc({ card: "c1", role: "mention", quote: "Save this list.", ref: "thread 7" });
  const add = { action: "card-source", generation, expectedTip: tip(), cardVersion: version(), source } as const;
  activity.offline = true;
  expect(await run(codex, add)).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  activity.offline = false;
  const pending = queue();
  expect(pending).toMatchObject([{ command: MANAGED_SOURCE, actor: codex.actor,
    args: { generation, source, cardVersion: add.cardVersion, expectedTip: add.expectedTip, actor: codex.actor } }]);
  expect((await run(claude, { ...edit, cardVersion: version(), expectedTip: tip() })).ok).toBeFalse();
  expect(queue()).toEqual(pending);
  expect(await sync(claude)).toMatchObject({ ok: true, value: { kind: "synced" } });
  expect(queue()).toBeEmpty();
  expect(doc(sourceDocPath("c1", "b"))).toEqual({ ...source, actor: codex.actor });
  const landed = tip();
  expect((await run(claude, { ...add, expectedTip: landed })).ok).toBeFalse();
  expect((await run(codex, { ...add, expectedTip: landed, source: { ...source, ref: "different" } })).ok).toBeFalse();
  expect(await run(codex, { ...add, expectedTip: landed })).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(tip()).toBe(landed);

  const next = { ...add, expectedTip: landed, source: { ...source, quote: "Visible now." } };
  activity.loseReply = true;
  expect(await run(claude, next)).toMatchObject({ ok: true, value: { kind: "queued" } });
  const published = tip();
  expect(queue()).toMatchObject([{ actor: claude.actor, attempt: { commit: published } }]);
  expect((await sync(codex)).ok).toBeTrue();
  expect(queue()).toBeEmpty();
  expect(tip()).toBe(published);
  expect(doc(sourceDocPath("c1", "c"))).toEqual({ ...next.source, actor: claude.actor });

  const peer = gitRecordPort(gitAt(cwd, runner));
  if (!peer) throw Error("missing origin");
  const stale = { ...add, expectedTip: published, source: { ...source, quote: "Waiting." } };
  activity.offline = true;
  expect(await run(codex, stale)).toMatchObject({ ok: true, value: { kind: "queued" } });
  activity.offline = false;
  const moved = await writeRecord(peer, () => ({ ops: [{ op: "create", path: sourceDocPath("c1", "d"),
    doc: { ...source, quote: "Concurrent source." } }] }), { validate: validateRecordDoc });
  if (moved.kind !== "landed") throw Error(moved.kind);
  expect((await sync(claude)).ok).toBeFalse();
  expect(queue()).toMatchObject([{ actor: codex.actor, args: { source: stale.source }, refused: expect.stringContaining("changed") }]);
  expect(tip()).toBe(moved.tip);
  expect(version()).toBe(add.cardVersion);
  expect(origin("ls-tree", RECORD_REF, "--", sourceDocPath("c1", "e"))).toBe("");
}
