import { expect } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { runManagedRequest } from "../runtime/codex/managed-request";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";

type Host = Parameters<typeof checkHostRestart>[0];

export async function managedRequestChecks(repo: TestRepo, host: Host, direct: boolean) {
  const { cwd, home, bin, codexRoot, sessionId, replies } = host;
  const command = join(codexRoot, "skills/spec/tools/runtime/codex/managed-request.ts");
  const turns: { id: string; status: string; items: unknown[] }[] = [];
  const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] },
    threadSource: null, ephemeral: false, turns };
  replies["thread/read"] = { thread };
  replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
    data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
  });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");

  function start(mode: string, alias = false) {
    const current = turns.at(-1);
    if (current) current.status = "completed";
    const name = alias ? "spec-" + mode : "spec";
    const skill = { type: "skill", name: "spec-driven:" + name, path: join(codexRoot, "skills", name, "SKILL.md") };
    const text = { type: "text", text: (alias ? "" : mode + " ") + "alpha 1" };
    turns.push({ id: mode, status: "inProgress", items: [{ id: "request-" + mode, type: "userMessage", content: [text, skill] }] });
  }

  function reply(question: string, answer: string, commentary?: string) {
    const current = turns.at(-1)!;
    current.status = "completed";
    if (commentary) current.items.push({ type: "agentMessage", phase: "commentary", id: "pack-" + current.id, text: commentary });
    const final = { type: "agentMessage", phase: "final_answer", id: "question-" + current.id, text: question };
    current.items.push(final);
    const user = { type: "userMessage", id: "answer-" + current.id, content: [{ type: "text", text: answer }] };
    turns.push({ id: "reply-" + current.id, status: "inProgress", items: [user] });
    return final;
  }

  async function invoke(...args: string[]) {
    const child = Bun.spawn([process.execPath, command, ...args], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 100_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
        GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(errors).toBe("");
    const result: Awaited<ReturnType<typeof runManagedRequest>> = JSON.parse(out);
    expect(code, out).toBe(result.ok ? 0 : 1);
    expect(result).not.toHaveProperty("value.receipt");
    return result;
  }

  const refs = () => repo.git("ls-remote", "origin");
  const before = refs();
  const target = ["alpha", "1"];
  const mode = direct ? "execute" : "resume";
  start(mode, direct);
  if (!direct) {
    const first = await invoke("resume", ...target);
    if (!first.ok) throw Error(first.reason);
    if (first.value.kind !== "orientation") throw Error("missing Stage A");
    const { commentary, finalAnswer } = first.value;
    expect(commentary).toContain("Stage A");
    expect(finalAnswer).toContain("Yes, resume");
    expect(finalAnswer).not.toContain("Stage A");
    expect(refs()).toBe(before);
    const final = reply(finalAnswer, "Yes, resume", commentary);
    final.text = commentary + "\n\n" + finalAnswer;
    expect(await invoke("reply", "resume", ...target)).toMatchObject({ ok: false, status: "reconcile" });
    expect(refs()).toBe(before);
    expect(existsSync(join(cwd, claimPath))).toBeFalse();
    final.text = finalAnswer;
  }
  const working = await invoke(...(direct ? [] : ["reply"]), mode, ...target);
  if (!working.ok) throw Error(working.reason);
  expect(working.value).toMatchObject({ kind: "working", plan: "files", pack: expect.any(String) });
  const held = refs();
  expect(held).toContain(claimRef("alpha", "1"));
  if (direct) return;
  start("update", true);
  const update = ["update", ...target, "--task", "#1", "--evidence", "2026-12-12 tests/checkout.ts"];
  const task = await invoke(...update);
  if (!task.ok) throw Error(task.reason);
  if (task.value.kind !== "update") throw Error("missing update preview");
  expect(task.value.finalAnswer).toContain("Do the thing");
  reply(task.value.finalAnswer, "Yes, update locally");
  const done = await invoke("reply", ...update);
  if (!done.ok) throw Error(done.reason);
  expect(done.value.kind).toBe("updated");
  repo.commitAll("approved update");
  start("handoff");
  const note = "Phase 1 done. Continue with phase 2.\n";
  const saved = await invoke("handoff", ...target, "--save-note", note);
  if (!saved.ok) throw Error(saved.reason);
  expect(saved.value.kind).toBe("note-saved");
  repo.commitAll("approved handoff note");
  const publish = await invoke("handoff", ...target);
  if (!publish.ok) throw Error(publish.reason);
  if (publish.value.kind !== "publication") throw Error("missing publication preview");
  expect(refs()).toBe(held);
  reply(publish.value.finalAnswer, "Yes, publish and hand off");
  const closed = await invoke("reply", "handoff", ...target);
  if (!closed.ok) throw Error(closed.reason);
  expect(closed.value).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch: "feat/alpha", opensAfter: ["2"] } });
  expect(refs()).not.toContain(claimRef("alpha", "1"));
  expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/alpha/in-flight/phase-1.md")).toBe(note.trim());
}
