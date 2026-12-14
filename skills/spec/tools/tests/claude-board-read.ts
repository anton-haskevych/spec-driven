import { expect } from "bun:test";
import { readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";

export async function staleClaudeReader(repo: TestRepo, home: string, bin: string, sessionId: string) {
  const peer = repo.clone("claude-reader");
  const cwd = realpathSync(peer.dir);
  const entry = join(home, "claude-package/skills/spec/tools/spec.ts");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const initial = remote("rev-parse", RECORD_REF);
  const main = remote("rev-parse", "main");
  const localRefs = () => peer.git("show-ref").split("\n").filter(row => !row.endsWith(" " + RECORD_TRACKING_REF));
  const before = localRefs();
  const tracking = () => peer.git("rev-parse", RECORD_TRACKING_REF);
  async function read() {
    const refs = remote("show-ref");
    const child = Bun.spawn([process.execPath, entry, "context", "execute", SPEC, "2"], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CLAUDE_CODE_SESSION_ID: sessionId,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "reader", GIT_AUTHOR_EMAIL: "reader@example.com",
      },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + error).toBe(0);
    expect(out).toContain(`<spec-pack spec="${SPEC}" mode="execute">`);
    expect(out).toContain("- [ ] 2.2 Beta");
    expect(remote("show-ref")).toBe(refs);
    expect(remote("rev-parse", "main")).toBe(main);
    expect(tracking()).toBe(remote("rev-parse", RECORD_REF));
    expect(localRefs()).toEqual(before);
    expect(peer.git("rev-parse", "HEAD")).toBe(main);
    expect(peer.git("status", "--porcelain")).toBe("");
    expect(readdirSync(join(cwd, ".git/spec-board"))).toEqual(["record-fetched"]);
    return out;
  }
  const first = await read();
  expect(first).toContain("Board: live · plan v1");
  expect(first).toContain("- [ ] 2.1 Alpha");
  return async (text: string, state: "live" | "ended") => {
    const tip = remote("rev-parse", RECORD_REF);
    const edit = state === "live" ? tip : remote("rev-parse", tip + "^");
    expect(remote("rev-parse", edit + "^")).toBe(initial);
    expect(tracking()).toBe(initial);
    const out = await read();
    expect(out).toContain("Board: live · plan v2");
    expect(out).toContain("Plan changed since this session loaded it (v1 → v2): plan edited");
    expect(out).toContain("- [ ] 2.1 " + text);
    expect(out).not.toContain("2.1 Alpha");
    const ref = { source: LOCAL_CODEX, id: sessionId };
    const stamp = peer.git("show", edit + ":" + sessionDocPath(ref));
    expect(readSessionDoc(JSON.parse(stamp)).doc).toMatchObject({
      ref, host: hostname(), who: "spec-tests", tree: "work", spec: SPEC, planVersion: 2,
    });
    expect(peer.git("show", edit + ":" + phaseDocPath(SPEC, "2"))).toContain(text);
    const sessions = out.split("\n").filter(line => line.startsWith("Session: "));
    expect(out.split("\n").filter(line => line.startsWith("Last plan change: "))).toEqual([
      `Last plan change: v2 by spec-tests on ${hostname()} · codex/${LOCAL_CODEX.key} · session ${sessionId.slice(0, 8)}`,
    ]);
    if (state === "ended") expect(sessions).toBeEmpty();
    else {
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toContain(`Session: execute by spec-tests on ${hostname()} (tree work)`);
      expect(sessions[0]).toContain(`codex/${LOCAL_CODEX.key} · session ${sessionId.slice(0, 8)}`);
    }
  };
}
