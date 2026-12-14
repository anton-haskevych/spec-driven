import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { sendPublication } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { fileCommits } from "../runtime/codex/shared-handoff-scope";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { completedHandoffChecks } from "./completed-handoff";
import type { TestRepo } from "./git-repo";
import { installedPath } from "./installed-commands";
import { fixture } from "./managed-entry";

const path = "docs/specs/alpha/in-flight/phase-1.md";
const note = "Completed the checkout change. Continue with the remaining tests.\n";
interface Turn { id: string; status: string; items: unknown[] }
interface Host {
  mode?: "isolated" | "configured";
  root: string;
  bin: string;
  home: string;
  cwd: string;
  sessionId: string;
  replies: Record<string, unknown>;
  original?: Turn;
  current: Turn;
}

export function handoffHost(host: Host) {
  const { root, bin, home, cwd, sessionId, replies, original, current } = host;
  const childPath = installedPath(bin);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
  const skill = { type: "skill", name: "spec-driven:spec-handoff", path: join(root, "skills/spec-handoff/SKILL.md") };
  const message = { type: "userMessage", id: "handoff-request", content: [skill, { type: "text", text: "alpha 1" }] };
  const question = { type: "agentMessage", id: "handoff-question", phase: "final_answer", text: "" };
  const answer = { type: "text", text: "Yes, publish and hand off", textElements: [] };
  const prompt = { id: "handoff", status: "inProgress", items: [message] };
  const approve = { id: "approval", status: "inProgress", items: [{ type: "userMessage", id: "approved", content: [answer] }] };
  const turns: Turn[] = [...(original ? [original] : []), { ...current, status: "completed" },
    ...Array.from({ length: 22 }, (_, i) => ({ id: "work-" + i, status: "completed", items: [] })), prompt];
  Object.defineProperty(replies, "thread/read", { value: {
    thread: { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, turns,
      ...(host.mode && { threadSource: null, ephemeral: false }) },
  } });
  let paged = false;
  replies["thread/turns/list"] = ({ limit, cursor }: { limit: number; cursor?: string }) => {
    const start = Number(cursor ?? 0);
    if (start > 0) paged = true;
    const data = turns.toReversed().slice(start, start + limit).map(({ id, status }) => ({ id, status }));
    return { data, nextCursor: start + limit >= turns.length ? null : String(start + limit) };
  };
  async function invoke(action: "writeNativeHandoffNote" | "prepareNativeHandoff" | "confirmNativeHandoff"
    | "prepareNativeJoinedHandoff" | "confirmNativeJoinedHandoff" | "update" | "confirm-update", body = note) {
    const edit = action === "update" || action === "confirm-update";
    const method = edit ? "host.update(JSON.parse(process.argv[3]), '" + host.mode + "')"
      : host.mode ? "host.handoff(process.argv[2], JSON.parse(process.argv[3]), '" + host.mode + "')"
      : "host[process.argv[2]](...JSON.parse(process.argv[3]))";
    const script = "const host = await import(process.argv[1]);console.log(JSON.stringify(await " + method + "));";
    const joined = action.includes("Joined");
    const args = ["alpha", "1", ...(joined || action === "writeNativeHandoffNote" ? [body] : [])];
    const module = joined ? "native-joined-handoff.ts" : "native-handoff.ts";
    const entry = host.mode ? "tests/managed-invocation-fixture.ts" : "runtime/codex/" + module;
    const child = Bun.spawn([process.execPath, "-e", script, join(root, "skills/spec/tools", entry),
      action, edit ? body : JSON.stringify(args)], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 100_000, env: {
        HOME: home, TMPDIR: home, PATH: childPath, CODEX_THREAD_ID: sessionId,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + errors).toBe(0);
    const result: Result<unknown> = JSON.parse(out);
    return result;
  }
  return { invoke, turns, prompt, message, question, approve, answer, get paged() { return paged; } };
}

export async function nativeHandoffChecks(repo: TestRepo, host: Host, fresh = false, docs: "main" | "branch" = "main") {
  const { cwd } = host;
  const fixture = handoffHost(host);
  const { invoke, turns, prompt, message, question, approve, answer } = fixture;
  const refs = () => repo.git("ls-remote", "origin");
  const before = refs();
  const main = repo.git("rev-parse", "main");
  const mirror = join(cwd, claimPath);
  const bytes = readFileSync(mirror, "utf8");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  repo.write("src/alpha.ts", "approved change");
  repo.commitAll("make the change");
  const work = repo.git("rev-parse", "HEAD");
  const edited = await invoke("writeNativeHandoffNote");
  if (!edited.ok) throw Error(edited.reason);
  expect(fixture.paged).toBeTrue();
  expect(readFileSync(join(cwd, path), "utf8")).toBe(note);
  expect(repo.git("status", "--porcelain", "--untracked-files=all")).toBe((fresh ? "?? " : "M ") + path);
  repo.commitAll("update only the note");
  const head = repo.git("rev-parse", "HEAD");
  const prepared = await invoke("prepareNativeHandoff");
  if (!prepared.ok) throw Error(prepared.reason);
  if (typeof prepared.value !== "string") throw Error("missing question");
  for (const part of [work, head, "src/alpha.ts", path, answer.text]) expect(prepared.value).toContain(part);
  turns.pop();
  turns.push({ ...prompt, status: "completed", items: [message, question] }, approve);
  question.text = prepared.value;
  answer.text = "Yes, resume";
  expect((await invoke("confirmNativeHandoff")).ok).toBeFalse();
  answer.text = "Yes, publish and hand off";
  question.text = prepared.value.replace(work, head);
  expect((await invoke("confirmNativeHandoff")).ok).toBeFalse();
  question.text = prepared.value;
  expect(refs()).toBe(before);
  expect(readFileSync(mirror, "utf8")).toBe(bytes);
  const finished = await invoke("confirmNativeHandoff");
  if (!finished.ok) throw Error(finished.reason);
  expect(finished.value).toMatchObject({ kind: "unopened", branch: "feat/alpha" });
  expect(remote("rev-parse", "feat/alpha")).toBe(head);
  expect(remote("show", "feat/alpha:" + path)).toBe(note.trim());
  if (docs === "main") expect(remote("show", "main:" + path)).toBe(note.trim());
  else expect(remote("rev-parse", "main")).toBe(main);
  expect(remote("ls-tree", "main", "--", "src/alpha.ts")).toBe("");
  expect(refs()).not.toContain(claimRef("alpha", "1"));
  expect(existsSync(mirror)).toBeFalse();
  if (docs === "main") expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  else expect(refs()).not.toContain(RECORD_REF);
  const after = refs();
  expect((await invoke("confirmNativeHandoff")).ok).toBeFalse();
  expect(refs()).toBe(after);
  await completedHandoffChecks(repo, host, docs);
}

export function publicationChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  describe("native publication safety", () => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("handoff-race-"); });
    afterAll(() => repo?.cleanup());
    test("a rewind before the atomic push preserves both origin tips, and non-descendants are never sent", () => {
      const { target } = fixture(repo, "main");
      const branch = "refs/heads/" + target.branch;
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const main = remote("rev-parse", "main");
      const expected = { branch: target.head, main, board: null };
      repo.write(path, note);
      repo.commitAll("note");
      const next = repo.git("rev-parse", "HEAD");
      let sends = 0;
      const git = gitAt(repo.dir, { run(argv, opts) {
        if (argv[1] === "push") {
          sends++;
          remote("update-ref", branch, main, target.head);
        }
        return runner.run(argv, opts);
      } });
      expect(sendPublication(git, target, main, { main }, expected).ok).toBeFalse();
      expect(sends).toBe(0);
      expect(sendPublication(git, target, next, { main, publish: next }, expected).ok).toBeFalse();
      expect(sends).toBe(1);
      expect(remote("rev-parse", branch)).toBe(main);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(fileCommits(git, target.head, next, path)).toEqual([{ sha: next, files: [path] }]);
      repo.write("docs/specs/other/plan.md", "other");
      repo.commitAll("unrelated plan");
      repo.write(path, "another note");
      repo.commitAll("last note");
      expect(fileCommits(git, target.head, repo.git("rev-parse", "HEAD"), path)).toBeUndefined();
    }, 20_000);
  });
}
