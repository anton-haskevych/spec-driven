import { instructionText } from "../plan/instruction";
import { expect } from "bun:test";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { MANAGED_SOURCE } from "../cards/intents";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { cardDoc, sessionDoc, sourceDoc } from "./record-factories";
import { withSettings } from "./tree";

export async function installedCardSource(repo: TestRepo, runner: Runner) {
  withSettings(repo, { people: ["spec-tests", "Other"] });
  repo.commitAll("board owners");
  repo.git("push", "-q", "origin", "main");
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing local board");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const raw = (path: string) => remote("show", RECORD_REF + ":" + path);
  const card = cardDocPath("c1");
  const other = cardDocPath("c2");
  const origin = sourceDocPath("c1", "a");
  const main = remote("rev-parse", "main");
  await withBoardPilot(repo, runner, async ({ cwd, bin, pilot, args, env, sessionId, replies, codex }) => {
    const own = { ref: { source: LOCAL_CODEX, id: sessionId }, host: hostname() };
    const prior = { ref: legacyClaudeRef(sessionId), host: hostname() };
    const stamp = sessionDocPath(own.ref);
    const session = sessionDoc({ ...own, who: "spec-tests", spec: "alpha", branch: "main", tree: basename(cwd), planVersion: 1 });
    const original = { ...sourceDoc({ card: "c1" }), actor: prior };
    const initial = await writeRecord(port, () => ({ ops: [
      { op: "update", path: specDocPath("alpha"), patch: { layout: RECORD_LAYOUT } },
      { op: "create", path: stamp, doc: session },
      { op: "create", path: card, doc: cardDoc({ id: "c1", assignee: "spec-tests", coveredBy: ["alpha"] }) },
      { op: "create", path: origin, doc: original },
      { op: "create", path: other, doc: cardDoc({ id: "c2", assignee: "Other" }) },
      { op: "create", path: sourceDocPath("c2", "a"), doc: sourceDoc({ card: "c2" }) },
    ] }), { validate: validateRecordDoc });
    if (initial.kind !== "landed") throw Error(initial.kind);
    const originalBytes = raw(origin);
    const script = join(codex, "skills/spec/tools/tests/installed-codex-card.ts");
    const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
    const turns: { id: string; status: string; items: unknown[] }[] = [];
    const message = (text: string, selected = true) => {
      const previous = turns.at(-1);
      if (previous) previous.status = "completed";
      const id = crypto.randomUUID();
      const input = { type: "text", text };
      turns.push({ id, status: "inProgress", items: [{ id: "in-" + id, type: "userMessage", content: selected ? [skill, input] : [input] }] });
      return input;
    };
    replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
      data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
    });
    async function invoke(argv: string[], denied = false, actor = sessionId, author = env.GIT_AUTHOR_NAME) {
      replies["thread/loaded/list"] = { data: [actor], nextCursor: null };
      replies["thread/read"] = { thread: { ...nativeThread(actor, cwd).thread, turns,
        threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
      const proc = Bun.spawn([process.execPath, script, ...args, ...argv], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: { ...env, CODEX_THREAD_ID: actor, GIT_AUTHOR_NAME: author },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, argv[0] + err + out).toBe(denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return {};
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    const quote = 'Keep  "both" events.\nUse original labels.';
    const url = "https://example.invalid/%41?id=27#original";
    const source = ["card", "source", "c1", "--quote", quote, "--app", "mail", "--at", "2026-12-01", "--ref", "request 7",
      "--person", "Sam", "--ref-url", url, "--role", "evidence"];
    message(instructionText(source.with(2, "c2")));
    await invoke(source.with(2, "c2"), true);
    message(instructionText(source.with(4, "Other words")));
    await invoke(source, true);
    expect(tip()).toBe(initial.tip);
    const before = [card, other, origin].map(raw);
    message(instructionText(source));
    const held = tip();
    await invoke(source, true, "another-editor");
    await invoke(source.with(10, "request 8"), true);
    await invoke(source.with(16, "mention"), true);
    const skillPath = skill.path;
    skill.path = join(codex, "skills/spec-update/SKILL.md");
    await invoke(source, true);
    skill.path = skillPath;
    const dir = outboxDir(join(cwd, ".git"));
    mkdirSync(dir, { recursive: true });
    const pending = join(dir, "pending");
    writeFileSync(pending, "keep");
    await invoke(source, true);
    expect(readFileSync(pending, "utf8")).toBe("keep");
    unlinkSync(pending);
    expect(tip()).toBe(held);
    expect(await invoke(source)).toMatchObject({ kind: "landed", sha: tip() });
    expect(remote("rev-parse", RECORD_REF + "^")).toBe(held);
    const added = sourceDocPath("c1", "b");
    expect(remote("diff", "--name-only", held, tip()).split("\n").sort()).toEqual([stamp, added].sort());
    expect([card, other, origin].map(raw)).toEqual(before);
    expect(raw(origin)).toBe(originalBytes);
    expect(parseJson(raw(added))).toEqual({ card: "c1", role: "evidence", quote, person: "Sam", ref: "request 7",
      refUrl: url, app: "mail", occurredAt: "2026-12-01", actor: own });
    expect(parseJson(raw(stamp))).toMatchObject({ ...own, mode: "execute", spec: "alpha" });
    const published = tip();
    await invoke(source, true);
    message("card source c1 " + quote);
    await invoke(source, true);
    await invoke(source.with(10, "changed reference"), true);
    expect(tip()).toBe(published);
    const started = Date.now();
    const ordinary = source.slice(0, 7).with(4, "Preserve this later source.");
    message(instructionText(ordinary));
    const wrapper = join(bin, "git");
    const git = Bun.which("git");
    if (!git) throw Error("missing Git");
    writeFileSync(wrapper, '#!/bin/sh\nif [ "$1" = push ]; then exit 1; fi\nexec "' + git + '" "$@"\n', { mode: 0o755 });
    try {
      expect(await invoke(ordinary)).toMatchObject({ kind: "queued", pending: 1,
        message: expect.stringContaining("Publication is unconfirmed. Review record sync") });
    } finally { unlinkSync(wrapper); }
    const argsOfSource = listOutbox(dir, [LOCAL_CODEX])[0]?.args;
    if (!isRecord(argsOfSource) || !isRecord(argsOfSource.source)) throw Error("missing queued source");
    const defaults = argsOfSource.source;
    if (typeof defaults.occurredAt !== "string") throw Error("missing source timestamp");
    expect(Date.parse(defaults.occurredAt)).toBeGreaterThanOrEqual(started - 1000);
    expect(defaults).toEqual({ card: "c1", quote: "Preserve this later source.", app: "mail", role: "mention",
      ref: "session " + sessionId, occurredAt: defaults.occurredAt });
    expect(listOutbox(dir, [LOCAL_CODEX])).toMatchObject([{ actor: own, command: MANAGED_SOURCE,
      args: { actor: own, expectedTip: published, source: defaults } }]);
    expect(tip()).toBe(published);
    const queue = () => listOutbox(dir, [LOCAL_CODEX]);
    const sync = ["record", "sync"];
    const file = join(dir, queue()[0]!.n + ".json");
    const saved = readFileSync(file, "utf8");
    message("record sync");
    await invoke(sync, true, "other-editor");
    await invoke(sync, true, sessionId, "Other");
    writeFileSync(file, saved.replace("Preserve", "Alter"));
    await invoke(sync, true);
    writeFileSync(file, saved);
    const competing = await writeRecord(port, () => ({ ops: [{ op: "update", path: card, patch: { note: "New card text" } }] }),
      { validate: validateRecordDoc });
    if (competing.kind !== "landed") throw Error(competing.kind);
    await invoke(sync, true);
    expect(tip()).toBe(competing.tip);
    expect(readFileSync(file, "utf8")).toBe(saved);
    remote("update-ref", RECORD_REF, published, competing.tip);
    message("record sync");
    expect(await invoke(sync)).toMatchObject({ kind: "synced", pending: 0, sha: tip() });
    expect(remote("rev-parse", RECORD_REF + "^")).toBe(published);
    expect(parseJson(raw(sourceDocPath("c1", "c")))).toEqual({ ...defaults, actor: own });
    expect(queue()).toBeEmpty();
    await invoke(sync, true);
    const sent = tip();
    const specifiedTime = source.slice(0, 9).with(4, "Already sent.");
    message(instructionText(specifiedTime));
    writeFileSync(wrapper, '#!/bin/sh\nif [ "$1" = push ]; then "' + git + '" "$@" >/dev/null 2>&1 || exit 2; exit 1; fi\nexec "'
      + git + '" "$@"\n', { mode: 0o755 });
    try {
      expect(await invoke(specifiedTime)).toMatchObject({ kind: "queued", pending: 1, message: expect.stringContaining("unconfirmed") });
    } finally { unlinkSync(wrapper); }
    const accepted = tip();
    expect(remote("rev-parse", accepted + "^")).toBe(sent);
    expect(parseJson(raw(sourceDocPath("c1", "d")))).toMatchObject({ quote: "Already sent.", actor: own,
      ref: "session " + sessionId, occurredAt: "2026-12-01" });
    const otherEntry = queueIntent(dir, { actor: own, session: sessionId, command: "field",
      args: { key: "owner", value: "Other", expected: null, spec: "alpha" } }, new Date());
    const unrelated = join(dir, otherEntry + ".json");
    const kept = readFileSync(unrelated, "utf8");
    message("record sync");
    await invoke(sync, true, sessionId, "Other");
    expect(readFileSync(unrelated, "utf8")).toBe(kept);
    expect(queue()).toHaveLength(2);
    expect(await invoke(sync)).toMatchObject({ kind: "synced", pending: 1, sha: accepted });
    expect(queue()).toMatchObject([{ n: otherEntry, command: "field" }]);
    await invoke(sync, true);
    expect(readFileSync(unrelated, "utf8")).toBe(kept);
    expect(tip()).toBe(accepted);
    expect(raw(origin)).toBe(originalBytes);
    expect(remote("rev-parse", "main")).toBe(main);
    expect(pilot.git("status", "--porcelain")).toBe("");
  });
}
