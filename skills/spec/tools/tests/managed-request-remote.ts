import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { joinedTickChecks } from "./joined-tick-remote";
import { offlineTickChecks, type Outage } from "./offline-tick-remote";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";
import { installedPath } from "./installed-commands";

type Host = Parameters<typeof checkHostRestart>[0];

export async function managedRequestChecks(repo: TestRepo, host: Host, direct: boolean, joined: boolean | Outage = false) {
  const { cwd, home, bin, codexRoot, sessionId, replies } = host;
  const childPath = installedPath(bin);
  const command = join(codexRoot, "skills/spec/tools/runtime/codex", "coordination-request.ts");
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
    const id = mode + "-" + turns.length;
    turns.push({ id, status: "inProgress", items: [{ id: "request-" + id, type: "userMessage", content: [text, skill] }] });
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
        HOME: home, TMPDIR: home, PATH: childPath, CODEX_THREAD_ID: thread.id,
        GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(errors).toBe("");
    const result: Awaited<ReturnType<typeof runCoordinationRequest>> = JSON.parse(out);
    expect(code, out).toBe(result.ok ? 0 : 1);
    expect(result).not.toHaveProperty("value.receipt");
    return result;
  }

  const refs = () => repo.git("ls-remote", "origin");
  const before = refs();
  const target = ["alpha", "1"];
  const mode = direct ? "execute" : "resume";
  start(mode, direct || joined === true);
  if (!direct) {
    const first = await invoke("resume", ...target);
    if (!first.ok) throw Error(first.reason);
    if (first.value.kind !== "orientation") throw Error("missing Stage A");
    const { commentary, finalAnswer } = first.value;
    expect(commentary).toContain("Stage A");
    expect(finalAnswer).toContain("start shared execution");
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
  expect(working.value).toMatchObject({ kind: "working", plan: joined ? "joined" : "files", pack: expect.any(String) });
  const held = refs();
  expect(held).toContain(claimRef("alpha", "1"));
  if (typeof joined === "string") return offlineTickChecks(repo, {
    sessionId, invoke, start, reply, home, bin, mode: joined,
    select(id) {
      thread.id = id;
      replies["thread/loaded/list"] = { data: [id], nextCursor: null };
    },
  });
  if (joined) return joinedTickChecks(repo, { sessionId, invoke, start, reply });
  const path = "docs/specs/alpha/in-flight/phase-1.md";
  if (direct) {
    expect(existsSync(join(cwd, path))).toBeFalse();
    repo.write("src/alpha.ts", "export const started = true;\n");
    repo.commitAll("start the fresh phase");
  } else {
    expect(readFileSync(join(cwd, path), "utf8")).toBe("Continue here.\n");
    start("update", true);
    const update = ["update", ...target, "--task", "#1", "--evidence", "2026-12-12 tests/checkout.ts"];
    const done = await invoke(...update);
    if (!done.ok) throw Error(done.reason);
    expect(done.value.kind).toBe("updated");
    repo.commitAll("approved update");
  }
  const work = repo.git("rev-parse", "HEAD");
  if (!direct) start("handoff", true);
  const note = direct ? "First note. Continue phase 1.\n" : "Phase 1 done. Continue with phase 2.\n";
  const count = turns.length;
  const closed = await invoke("handoff", ...target, "--note", note);
  expect(turns).toHaveLength(count);
  expect(closed).toMatchObject({ ok: true, value: { kind: "closed" } });
  expect(closed).not.toHaveProperty("value.finalAnswer");
  expect(repo.git("rev-parse", "HEAD^")).toBe(work);
  expect(repo.git("diff", "--name-only", work, "HEAD")).toBe(path);
  expect(readFileSync(join(cwd, path), "utf8")).toBe(note);
  if (!closed.ok) throw Error(closed.reason);
  expect(closed.value).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch: "feat/alpha", opensAfter: direct ? ["1", "2"] : ["2"] } });
  expect(refs()).not.toContain(claimRef("alpha", "1"));
  expect(existsSync(join(cwd, claimPath))).toBeFalse();
  expect(repo.git("--git-dir", repo.origin, "ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat/alpha")).toBe(repo.git("rev-parse", "HEAD"));
  expect(repo.git("--git-dir", repo.origin, "show", "main:" + path)).toBe(note.trim());
}
