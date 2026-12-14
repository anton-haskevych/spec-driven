import { expect } from "bun:test";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { SPEC } from "./join-fixtures";

export interface ReaderHost {
  bin: string;
  home: string;
  root: string;
  revision: string;
  replies: Record<string, unknown>;
}

export async function sessionNotice(peer: WorkingCopy, host: ReaderHost, stale = false) {
  const { root, replies, home, bin } = host;
  const cwd = realpathSync(peer.dir);
  const id = "codex-reader";
  const args = ["session", "notice", SPEC];
  const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
  const request = { type: "text", text: args.join(" ") };
  const turn = { id: crypto.randomUUID(), status: "inProgress", items: [
    { type: "userMessage", id: crypto.randomUUID(), content: [skill, request] },
  ] };
  const prior = { ...replies };
  replies["thread/loaded/list"] = { data: [id], nextCursor: null };
  replies["thread/read"] = { thread: { ...nativeThread(id, cwd).thread, turns: [turn], threadSource: null,
    ephemeral: false, status: { type: "active", activeFlags: [] } } };
  replies["thread/turns/list"] = { data: [{ id: turn.id, status: turn.status }], nextCursor: null };
  const listing = { name: skill.name, path: skill.path, enabled: true, pluginId: "spec-driven@spec-driven-marketplace" };
  replies["skills/list"] = { data: [{ cwd, skills: [listing], errors: [] }] };
  try {
    const before = peer.git("show-ref");
    const remote = peer.git("ls-remote", "--refs", "origin");
    const proc = Bun.spawn([process.execPath, join(root, "skills/spec/tools/runtime/codex/session-notice.ts"), ...args], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: id,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
      },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, out + err).toBe(stale ? 1 : 0);
    expect(peer.git("show-ref")).toBe(before);
    expect(peer.git("ls-remote", "--refs", "origin")).toBe(remote);
    const result = parseJson(out);
    if (!isRecord(result) || result.ok === stale) throw Error(out);
    if (stale) return;
    if (!isRecord(result.value) || result.value.kind !== "notice") throw Error(out);
    return result.value;
  } finally {
    delete replies["thread/turns/list"];
    Object.assign(replies, prior);
  }
}

export async function observe(peer: WorkingCopy, host: ReaderHost, args: string[]) {
  const { bin, home, root, revision, replies } = host;
  const cwd = realpathSync(peer.dir);
  const id = "codex-reader";
  replies["thread/loaded/list"] = { data: [id], nextCursor: null };
  replies["thread/read"] = nativeThread(id, cwd);
  try {
    const child = Bun.spawn([process.execPath, join(root, "skills/spec/tools/codex.ts"), "--observe", "--revision", revision, "--", ...args], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: id,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + errors).toBe(0);
    return out;
  } finally { replies["thread/loaded/list"] = { data: [], nextCursor: null }; }
}

export async function staleCodexReader(repo: TestRepo, peer: WorkingCopy, host: ReaderHost, sessionId: string) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const joined = remote("rev-parse", RECORD_REF);
  const head = peer.git("rev-parse", "HEAD");
  expect(head).toBe(remote("rev-parse", "main^"));
  const localRefs = () => peer.git("show-ref").split("\n").filter(row => !row.endsWith(" " + RECORD_TRACKING_REF));
  const before = localRefs();
  peer.write("src/local.ts", "staged work\n");
  peer.git("add", "src/local.ts");
  peer.write("src/local.ts", "unstaged work\n");

  async function context() {
    const refs = remote("show-ref");
    const out = await observe(peer, host, ["context", SPEC, "2"]);
    expect(out).toContain(`<spec-pack spec="${SPEC}" mode="context">`);
    expect(out).not.toContain("Plan changed since this session loaded it");
    expect(remote("show-ref")).toBe(refs);
    expect(peer.git("rev-parse", RECORD_TRACKING_REF)).toBe(remote("rev-parse", RECORD_REF));
    expect(localRefs()).toEqual(before);
    expect(peer.git("rev-parse", "HEAD")).toBe(head);
    expect(peer.git("status", "--porcelain")).toBe("AM src/local.ts");
    expect(peer.git("show", ":src/local.ts")).toBe("staged work");
    expect(readFileSync(join(peer.dir, "src/local.ts"), "utf8")).toBe("unstaged work\n");
    expect(readdirSync(join(peer.dir, ".git/spec-board"))).toEqual(["record-fetched"]);
    return out.split("\n");
  }

  const first = await context();
  expect(first).toContain("Board: live · plan v1");
  expect(first.filter(line => line.startsWith("Last plan change:"))).toBeEmpty();
  expect(first.filter(line => line.startsWith("Session:"))).toEqual([
    expect.stringContaining(`Session: execute by spec-tests on ${hostname()} (tree pilot), last wrote `),
  ]);
  expect(first.filter(line => line.startsWith("- [ ]"))).toEqual(["- [ ] 2.1 Alpha", "- [ ] 2.2 Beta"]);

  return async () => {
    expect(peer.git("rev-parse", RECORD_TRACKING_REF)).toBe(joined);
    const last = await context();
    expect(last).toContain("Board: live · plan v2");
    expect(last.filter(line => line.startsWith("Last plan change:"))).toEqual([
      `Last plan change: v2 by spec-tests on ${hostname()} · claude/claude-code · session ${sessionId.slice(0, 8)}`,
    ]);
    expect(last.filter(line => line.startsWith("Session:"))).toBeEmpty();
    expect(last.filter(line => line.startsWith("- [ ]"))).toEqual(["- [ ] 2.1 Approved wording", "- [ ] 2.2 Beta"]);
    expect(last.join("\n")).not.toContain("2.1 Alpha");
  };
}
