import { checkQuestion } from "./pickup-question";
import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { fullCommit } from "../core/commit";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { claimPath } from "./claims-managed-fixture";
import type { WorkingCopy } from "./git-repo";

interface Receiver {
  docs: "main" | "branch";
  lost: boolean;
  renew: boolean;
  pilot: WorkingCopy;
  cwd: string;
  root: string;
  branch: string;
  note: string;
  path: string;
  sender: string;
  fresh: string;
  turns: { id: string; status: string; items: unknown[] }[];
  read: Record<string, unknown>;
  run(args: string[], denied?: boolean): Promise<Record<string, unknown>>;
  stopAfterFeature(args: string[]): Promise<Record<string, unknown>>;
  replacement?(): Promise<() => void>;
  displaced(): Promise<void>;
  duringLease(change: () => void, check: () => Promise<void>): Promise<void>;
  remote(...args: string[]): string;
  sends(): string[];
}

export function receiverTurns(host: Pick<Receiver, "root" | "turns" | "note">, phase = "1") {
  const { turns, note } = host;
  function turn(content: unknown[]) {
    turns.at(-1)!.status = "completed";
    const id = "receive-" + turns.length;
    turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: "user-" + id, content }] });
  }

  function select(mode: "resume" | "handoff" | "update") {
    turn([{ type: "skill", name: "spec-driven:spec", path: join(host.root, "skills/spec/SKILL.md") },
      { type: "text", text: mode + " alpha " + phase }]);
  }

  function reply(preview: Record<string, unknown>, text: string) {
    const active = turns.at(-1)!;
    if (typeof preview.finalAnswer !== "string") throw Error("missing approval question");
    checkQuestion(preview.finalAnswer, text, phase);
    if (preview.kind === "orientation") {
      expect(preview.commentary).toContain(note.trim());
      active.items.push({ type: "agentMessage", phase: "commentary", id: "pack-" + active.id, text: preview.commentary });
    }
    active.items.push({ type: "agentMessage", phase: "final_answer", id: "question-" + active.id, text: preview.finalAnswer });
    turn([{ type: "text", text, textElements: [] }]);
  }

  return { select, reply };
}

export async function resumeAfterClaude(host: Receiver) {
  const { cwd, pilot, branch, remote, path, note, run, turns, sends, read } = host;
  const target = ["alpha", "1"];
  const claim = claimRef("alpha", "1");
  const refs = () => remote("show-ref");
  const head = () => pilot.git("rev-parse", "HEAD");
  const actor = { id: host.fresh, source: LOCAL_CODEX };
  const main = remote("rev-parse", "main");
  const sent = remote("rev-parse", branch);
  const docsMain = host.docs === "main";
  const record = docsMain ? remote("rev-parse", RECORD_REF) : "";
  const noteAt = (rev: string) => remote("rev-parse", rev + ":" + path);
  const originalNote = noteAt(branch);
  const originalMain = noteAt(main);
  const mirror = join(cwd, claimPath);
  const before = refs();
  const firstCount = sends().length;

  const { select, reply } = receiverTurns(host);

  const unchanged = () => {
    expect(remote("rev-parse", "main")).toBe(main);
    expect(noteAt("main")).toBe(originalMain);
    expect(noteAt(branch)).toBe(originalNote);
    expect(readFileSync(join(cwd, path), "utf8")).toBe(note);
    expect(pilot.git("status", "--porcelain")).toBe("");
  };
  expect(host.fresh).not.toBe(host.sender);
  expect(head()).toBe(sent);
  unchanged();
  let synced = sent;
  let temporary: string | undefined;
  if (docsMain) {
    expect(originalMain).toBe(originalNote);
    reply(read, "Yes, sync");
    const reorient = await run(["reply", "resume", ...target]);
    synced = head();
    expect(reorient).toMatchObject({ kind: "reorient", head: synced });
    expect(synced).not.toBe(sent);
    expect(refs()).toBe(before.replace(sent, synced));
    expect(remote("rev-parse", synced + "^{tree}")).toBe(remote("rev-parse", sent + "^{tree}"));
    expect(remote("merge-base", main, synced)).toBe(main);
    expect(existsSync(mirror)).toBeFalse();
    expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
    const syncSends = sends().slice(firstCount);
    expect(syncSends).toHaveLength(3);
    temporary = syncSends[0]?.split(" ").at(-1)?.split(":")[0];
    if (!temporary || !fullCommit(temporary)) throw Error("missing temporary reservation");
    expect(JSON.parse(remote("log", "-1", "--format=%B", temporary))).toMatchObject({ ref: actor, workspace: cwd, branch });
    expect(syncSends[2]).toContain("--force-with-lease=" + claim + ":" + temporary);
    unchanged();

    const released = refs();
    await run(["reply", "resume", ...target], true);
    select("resume");
    const again = await run(["resume", ...target]);
    expect(again.kind).toBe("orientation");
    expect(again.finalAnswer).not.toBe(read.finalAnswer);
    expect(again.finalAnswer).toContain(synced);
    expect(refs()).toBe(released);
    expect(existsSync(mirror)).toBeFalse();
    reply(again, "Yes, resume");
  } else {
    expect(remote("for-each-ref", RECORD_REF)).toBe("");
    expect(refs()).toBe(before);
    reply(read, "Yes, resume");
  }
  const active = await run(["reply", "resume", ...target]);
  expect(active).toMatchObject({ kind: "working", plan: "files", pack: expect.stringContaining(note.trim()) });
  const lease = remote("rev-parse", claim);
  const board = docsMain ? remote("rev-parse", RECORD_REF) : null;
  const registration = sessionDocPath(actor);
  if (temporary) expect(lease).not.toBe(temporary);
  expect(JSON.parse(remote("log", "-1", "--format=%B", lease))).toMatchObject({ ref: actor, workspace: cwd, branch });
  if (board) {
    expect(remote("rev-parse", board + "^")).toBe(record);
    expect(JSON.parse(remote("show", board + ":" + registration))).toMatchObject({ ref: actor, spec: "alpha", branch, mode: "execute" });
    expect(remote("ls-tree", board, "--", sessionDocPath(legacyClaudeRef(host.sender)))).toBe("");
  } else expect(remote("for-each-ref", RECORD_REF)).toBe("");
  const bytes = readFileSync(mirror, "utf8");
  expect(JSON.parse(bytes)).toMatchObject({ ref: actor, workspace: cwd, originClaimSha: lease });
  const held = refs();
  const count = sends().length;
  await host.displaced();
  expect(refs()).toBe(held);
  expect(sends()).toHaveLength(count);
  expect(readFileSync(mirror, "utf8")).toBe(bytes);
  unchanged();

  pilot.write("src/codex.ts", "export const received = true;\n");
  pilot.commitAll("continue from Claude");
  const work = head();
  const next = note + "Codex confirmed the continuation.\n";
  select("handoff");
  const handoff = ["handoff", ...target];
  expect((await run([...handoff, "--save-note", next])).kind).toBe("note-saved");
  pilot.git("commit", "-m", "separate Codex note", "--only", "--", path);
  const publication = await run(handoff);
  expect(publication.kind).toBe("publication");
  for (const text of [synced, work, head(), ...(docsMain ? [main] : []), JSON.stringify(next)]) expect(publication.finalAnswer).toContain(text);
  expect(refs()).toBe(held);
  reply(publication, "Yes, publish and hand off");
  let retained: (() => void) | undefined;
  if (host.lost) {
    const finish = ["reply", ...handoff];
    expect(await host.stopAfterFeature(finish)).toMatchObject({ status: "reconcile", accepted: { branch, head: head(), work, note: path } });
    expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
    expect((await run(["--stop-after-feature", ...finish], true)).status).toBe("blocked");
    const landed = refs();
    expect(landed).toBe(held.replace(sent, head()));
    expect(sends()).toHaveLength(count + 1);
    expect(readFileSync(mirror, "utf8")).toBe(bytes);
    expect(remote("rev-parse", claim)).toBe(lease);
    expect(remote("rev-parse", "main")).toBe(main);
    expect(remote("for-each-ref", RECORD_REF)).toBe("");
    const refused = async (args = finish) => {
      const before = refs();
      expect(await run(args, true)).toMatchObject({ status: "reconcile" });
      expect(refs()).toBe(before);
      expect(sends()).toHaveLength(count + 1);
      expect(readFileSync(mirror, "utf8")).toBe(bytes);
    };
    const prompt = turns.at(-2)!.items;
    const approved = turns.at(-1)!;
    if (host.renew) {
      approved.items.push({ type: "agentMessage", phase: "final_answer", id: "unconfirmed", text: "Keep the claim." });
      select("handoff");
      retained = await host.replacement?.();
      const answer = approved.items.shift();
      await refused(handoff);
      approved.items.unshift(answer);
      remote("update-ref", "refs/heads/" + branch, sent, head());
      await refused(handoff);
      remote("update-ref", "refs/heads/" + branch, head(), sent);
      const question = await run(handoff);
      expect(question).toMatchObject({ kind: "release-only", plan: "files" });
      for (const text of [work, head(), main, branch, JSON.stringify(next), "No commits will be sent."])
        expect(question.finalAnswer).toContain(text);
      expect(question.finalAnswer).not.toContain("Yes, publish and hand off");
      expect(refs()).toBe(landed);
      expect(sends()).toHaveLength(count + 1);
      reply(question, "Yes, release only");
      const release = turns.at(-1)!;
      const message = release.items.shift();
      release.items.push({ type: "userMessage", id: "wrong", content: [{ type: "text", text: "Yes, publish and hand off" }] });
      await refused();
      release.items[0] = message;
      const original = approved.items[0];
      await host.duringLease(() => {
        approved.items[0] = { type: "userMessage", id: "replaced", content: [{ type: "text", text: "Yes, publish and hand off" }] };
      }, refused);
      approved.items[0] = original;
      const previous = turns.at(-2)!.items;
      const exact = previous.pop();
      previous.push({ type: "agentMessage", phase: "final_answer", id: "changed", text: question.finalAnswer + "?" });
      await refused();
      previous[previous.length - 1] = exact;
    }
    const saved = prompt.pop();
    prompt.push({ type: "agentMessage", phase: "final_answer", id: "other", text: "Publish another note?" });
    await refused();
    prompt[prompt.length - 1] = saved;
    const replacement = JSON.parse(remote("log", "-1", "--format=%B", lease));
    replacement.ref = { ...actor, id: crypto.randomUUID() };
    const different = remote("commit-tree", lease + "^{tree}", "-m", JSON.stringify(replacement));
    for (const [ref, current, other] of [[claim, lease, different], ["refs/heads/main", main, work],
      ["refs/heads/" + branch, head(), sent]] as const) {
      remote("update-ref", ref, other, current);
      await refused();
      remote("update-ref", ref, current, other);
    }
    expect(refs()).toBe(landed);
  }
  const state = join(cwd, ".git/spec-board");
  const markers = () => readdirSync(state).filter(name => name.startsWith("entry-")).sort()
    .map(name => [name, readFileSync(join(state, name), "utf8")]);
  const prior = markers();
  expect(await run(["reply", ...handoff])).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
  retained?.();
  if (host.lost) expect(markers()).toEqual(prior);
  const sentAgain = sends().slice(count);
  expect(sentAgain).toHaveLength(docsMain ? 3 : 2);
  expect(sentAgain[0]).toContain("--atomic");
  expect(sentAgain[1]).toContain("--force-with-lease=" + claim + ":" + lease);
  if (board) expect(sentAgain[2]).toContain("--force-with-lease=" + RECORD_REF + ":" + board);
  expect(remote("rev-parse", branch)).toBe(head());
  expect(remote("show", branch + ":src/alpha.ts")).toBe("Claude work");
  expect(remote("show", branch + ":src/codex.ts")).toContain("received");
  expect(remote("show", branch + ":" + path)).toBe(next.trim());
  if (board) {
    expect(remote("rev-parse", "main^")).toBe(main);
    expect(remote("diff", "--name-only", main, "main")).toBe(path);
    expect(remote("show", "main:" + path)).toBe(next.trim());
    expect(remote("diff", "--name-status", board, RECORD_REF)).toBe("D\t" + registration);
  } else {
    expect(remote("rev-parse", "main")).toBe(main);
    expect(remote("for-each-ref", RECORD_REF)).toBe("");
  }
  expect(remote("for-each-ref", claim)).toBe("");
  if (host.lost) {
    const finished = refs();
    await run(["reply", ...handoff], true);
    expect(refs()).toBe(finished);
    expect(sends()).toHaveLength(count + 2);
  }
  expect(existsSync(mirror)).toBeFalse();
  expect(listOutbox(outboxDir(join(cwd, ".git")))).toBeEmpty();
  expect(pilot.git("status", "--porcelain")).toBe("");
}
