import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { nativeThread } from "./codex-fixture";
import type { WorkingCopy } from "./git-repo";

export interface ReaderHost {
  bin: string;
  home: string;
  root: string;
  revision: string;
  replies: Record<string, unknown>;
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

