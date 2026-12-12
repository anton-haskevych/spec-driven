import { expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { RuntimeId } from "../runtime/sessions";
import { liveSession } from "./factories";
import { checkHostRestart } from "./host-restart-fixture";
import type { WorkingCopy } from "./git-repo";
import type { RestartFixture } from "./installed-restart-child";

export async function checkInstalledRestart(pilot: WorkingCopy, home: string, assets: CandidateAssets,
  runtime: RuntimeId | "host" | typeof checkHostRestart) {
  const cwd = realpathSync(pilot.dir);
  const { root: codexRoot, version, revision } = assets;
  const claudeRoot = join(home, "claude-package");
  cpSync(codexRoot, claudeRoot, { recursive: true });
  const bin = join(home, "bin");
  const sessions = join(home, ".claude/sessions");
  mkdirSync(bin);
  mkdirSync(sessions, { recursive: true });
  const sessionId = "namesake";
  const procStart = "Thu Oct  1 22:53:33 2026";
  const session = liveSession({ sessionId, cwd, procStart, pid: process.pid });
  const sessionPath = join(sessions, process.pid + ".json");
  if (runtime === "codex" || runtime === "claude") writeFileSync(sessionPath, JSON.stringify(session));
  const marketplace = "spec-driven-marketplace";
  const id = "spec-driven@" + marketplace;
  const listing = [{ id, version, enabled: true, scope: "user", installPath: claudeRoot }];
  const socketPath = join(home, "r.sock");
  const daemon = { socketPath, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  function command(name: string, args: string, result: unknown) {
    writeFileSync(join(bin, name), `#!${process.execPath}
if (Bun.argv.slice(2).join(" ") !== ${JSON.stringify(args)}) process.exit(99);
console.log(${JSON.stringify(JSON.stringify(result))});
`, { mode: 0o755 });
  }
  command("claude", "plugin list --json", listing);
  command("codex", "app-server daemon version", daemon);
  writeFileSync(join(bin, "ps"), `#!/bin/sh\necho "${process.pid} ${procStart}"\n`, { mode: 0o755 });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

  const alias = join(codexRoot, "skills/spec-execute/SKILL.md");
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codexRoot, "skills/spec/SKILL.md") };
  const skills = [skill, { ...skill, name: "spec-driven:spec-execute", path: alias }];
  if (typeof runtime === "function") skills.push({ ...skill, name: "spec-driven:spec-resume", path: join(codexRoot, "skills/spec-resume/SKILL.md") });
  if (typeof runtime === "function") skills.push({ ...skill, name: "spec-driven:spec-handoff", path: join(codexRoot, "skills/spec-handoff/SKILL.md") });
  if (typeof runtime === "function") skills.push({ ...skill, name: "spec-driven:spec-update", path: join(codexRoot, "skills/spec-update/SKILL.md") });
  const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE", disabledReason: null };
  const replies: Record<string, unknown> = {
    initialize: { codexHome: join(home, ".codex") },
    "thread/loaded/list": { data: [sessionId], nextCursor: null },
    "thread/read": { thread: { id: sessionId, cwd, updatedAt: 1794225600, status: { type: "active", activeFlags: [] } } },
    "skills/list": { data: [{ cwd, skills, errors: [] }] },
  };
  const wrongVersion = join(home, "wrong-version");
  let staleReads = 0;
  const server = Bun.serve({ unix: socketPath,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: { message(ws, frame) {
      const request = JSON.parse(String(frame));
      if (request.id === undefined) return;
      const stale = existsSync(wrongVersion) && request.method === "plugin/installed";
      if (stale) staleReads++;
      const plugins = [{ ...plugin, localVersion: stale ? "0.0.1" : version }];
      const result = request.method === "plugin/installed"
        ? { marketplaces: [{ name: marketplace, plugins }], marketplaceLoadErrors: [] } : replies[request.method];
      ws.send(JSON.stringify({ id: request.id, result: typeof result === "function" ? result(request.params) : result }));
    } },
  });
  try {
    if (typeof runtime === "function") return await runtime({ cwd, home, bin, sessionId, sessionPath, session, replies, alias, codexRoot });
    if (runtime === "host") {
      await checkHostRestart({ cwd, home, bin, sessionId, sessionPath, session, replies, alias, codexRoot });
      expect(pilot.git("ls-remote", "--refs", "origin", "refs/spec-claims/*")).toBe("");
      return;
    }
    const input: RestartFixture = { cwd, runtime, claudeRoot, codexRoot, version, revision, alias, sessionId, wrongVersion };
    const root = runtime === "codex" ? codexRoot : claudeRoot;
    const entry = join(root, "skills/spec/tools/tests/installed-restart-child.ts");
    const child = Bun.spawn([process.execPath, entry, JSON.stringify(input)], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 80_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
        CODEX_THREAD_ID: runtime === "codex" ? sessionId : "",
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
      },
    });
    const [output, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, errors + output).toBe(0);
    expect(staleReads).toBeGreaterThan(0);
    expect(pilot.git("ls-remote", "--refs", "origin", "refs/spec-claims/*")).toBe("");
  } finally {
    server.stop(true);
  }
}
