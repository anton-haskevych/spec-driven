import { expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CandidateAssets } from "../runtime/codex/candidate";
import { nativeThread } from "./codex-fixture";
import type { WorkingCopy } from "./git-repo";
import type { CleanupFixture } from "./paired-cleanup-child";

export async function checkPairedCleanup(pilot: WorkingCopy, home: string, assets: CandidateAssets) {
  const cwd = realpathSync(pilot.dir);
  const { root: codexRoot, version, revision } = assets;
  const claudeRoot = join(home, "claude-package");
  cpSync(codexRoot, claudeRoot, { recursive: true });
  const bin = join(home, "bin");
  const trees = join(home, "trees");
  const path = join(trees, "checkout");
  const lock = join(cwd, ".git/spec-board/workspace.lock");
  for (const dir of [bin, trees, join(home, ".claude/sessions")]) mkdirSync(dir, { recursive: true });
  pilot.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + JSON.stringify(trees) + "\n---\n");
  pilot.commitAll("checkout phases");
  pilot.git("push", "-q", "origin", "main");
  const marketplace = "spec-driven-marketplace";
  const id = "spec-driven@" + marketplace;
  const socketPath = join(home, "c.sock");
  function command(name: string, args: string, result: unknown) {
    const program = "#!" + process.execPath + "\nif (Bun.argv.slice(2).join(' ') !== " + JSON.stringify(args)
      + ") process.exit(99);\nconsole.log(" + JSON.stringify(JSON.stringify(result)) + ");\n";
    writeFileSync(join(bin, name), program, { mode: 0o755 });
  }
  command("claude", "plugin list --json", [{ id, version, enabled: true, scope: "user", installPath: claudeRoot }]);
  command("codex", "app-server daemon version", { status: "running", socketPath, cliVersion: "0.177.1", appServerVersion: "0.177.1" });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skill = (name: string) => ({ name: "spec-driven:" + name, path: join(codexRoot, "skills", name, "SKILL.md") });
  const skills = ["spec", "spec-execute", "spec-handoff", "spec-status"].map(name => ({ ...skill(name), pluginId: id, enabled: true }));
  const turnFile = join(home, "turn.json");
  let resumed = false;
  let occupied = false;
  let lockedReads = 0;
  const server = Bun.serve({ unix: socketPath,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: { message(ws, frame) {
      const request = JSON.parse(String(frame));
      if (request.id === undefined) return;
      const { entry, change } = existsSync(turnFile) ? JSON.parse(readFileSync(turnFile, "utf8")) : { entry: "spec-execute" };
      const locked = existsSync(lock);
      if (!locked) lockedReads = 0;
      else if (request.method === "thread/read" && request.params.includeTurns) lockedReads++;
      const replace = lockedReads >= 5 && change === "resume";
      const late = lockedReads >= 4 && change === "occupied";
      const turn = { id: replace ? "replacement" : "active", status: "inProgress" };
      const message = { id: "input", type: "userMessage", content: [{ type: "text", text: "Workspace request" }, { type: "skill", ...skill(entry) }] };
      const threadId = request.params?.threadId;
      if (replace && request.method === "thread/read" && request.params.includeTurns) resumed = true;
      if (late && request.method === "thread/read" && threadId === "other") occupied = true;
      const current = nativeThread(threadId, threadId === "other" ? path : cwd).thread;
      const replies: Record<string, unknown> = {
        initialize: { codexHome: join(home, ".codex") },
        "thread/loaded/list": { data: late ? ["initiator", "other"] : ["initiator"], nextCursor: null },
        "thread/read": { thread: { ...current, status: { type: "active", activeFlags: [] },
          turns: request.params?.includeTurns ? [{ ...turn, items: [message] }] : [] } },
        "thread/turns/list": { data: [turn], nextCursor: null },
        "plugin/installed": { marketplaces: [{ name: marketplace, plugins: [plugin] }], marketplaceLoadErrors: [] },
        "skills/list": { data: [{ cwd, skills, errors: [] }] },
      };
      ws.send(JSON.stringify({ id: request.id, result: replies[request.method] }));
    } },
  });
  try {
    const input: CleanupFixture = { cwd, revision, codexRoot, claudeRoot, path };
    const entry = join(codexRoot, "skills/spec/tools/tests/paired-cleanup-child.ts");
    const child = Bun.spawn([process.execPath, entry, JSON.stringify(input)], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 145_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: "initiator",
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
    });
    const [output, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, errors + output).toBe(0);
    expect(resumed).toBeTrue();
    expect(occupied).toBeTrue();
    expect(existsSync(join(cwd, ".git/spec-board/writer-floor.json"))).toBeFalse();
  } finally { server.stop(true); }
}
