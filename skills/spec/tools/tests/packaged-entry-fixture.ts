import { chmodSync, cpSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { WorkingCopy } from "./git-repo";
import type { Tree } from "./tree";

export function copyCandidateFiles(root: string) {
  for (const path of ["skills", "agents", "scripts", ".codex-plugin", ".claude-plugin", "codex-hooks", "hooks"]) {
    cpSync(join(import.meta.dir, "../../../..", path), join(root, path), { recursive: true });
  }
}

function copyCandidate(tree: Tree) {
  const root = join(realpathSync(tree.root), "candidate");
  mkdirSync(root);
  copyCandidateFiles(root);
  const assets = inspectCandidate(root);
  if (!assets.ok) throw new Error(assets.reason);
  return assets.value;
}

export function packagedFixture(tree: Tree, pilot: WorkingCopy, legacy: WorkingCopy) {
  const stops: (() => void)[] = [];
  const { root, revision, version } = copyCandidate(tree);

  async function cli(args: string[], extraEnv: Record<string, string> = {}) {
    const child = Bun.spawn([process.execPath, join(root, "skills/spec/tools/codex.ts"), ...args], {
      cwd: realpathSync(pilot.dir), stdout: "pipe", stderr: "pipe", timeout: 25_000,
      env: { ...process.env, TMPDIR: tree.root, CODEX_THREAD_ID: "package-own", CLAUDE_CODE_SESSION_ID: "", CODEX_HOME: "",
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...extraEnv },
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { stdout, stderr, code };
  }

  function options(mode = "execute"): string[] {
    return ["--request", `${mode} checkout 2`, "--revision", revision, "--legacy-project", legacy.dir];
  }

  function fixtureDaemon(threadId = "package-own", home = homedir()) {
    const methods: string[] = [];
    const socket = join(tree.root, `${threadId}.sock`);
    const server = Bun.serve({ unix: socket,
      fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
      websocket: { message(ws, message) {
        const request = JSON.parse(String(message));
        methods.push(request.method);
        if (request.id === undefined) return;
        const result = request.method === "initialize" ? { userAgent: "codex/0.177.1", codexHome: join(home, ".codex") }
          : request.method === "thread/loaded/list" ? { data: [threadId], nextCursor: null }
            : { thread: { id: threadId, cwd: realpathSync(pilot.dir), updatedAt: 1794225600, status: { type: "idle" } } };
        ws.send(JSON.stringify({ id: request.id, result }));
      } },
    });
    stops.push(() => server.stop(true));
    const bin = join(tree.root, `bin-${threadId}`);
    mkdirSync(bin);
    const daemon = { status: "running", socketPath: socket, cliVersion: "0.177.1", appServerVersion: "0.177.1" };
    writeFileSync(join(bin, "codex"), `#!${process.execPath}\nif (Bun.argv.slice(2).join(' ') !== 'app-server daemon version') process.exit(99);\nconsole.log(${JSON.stringify(JSON.stringify(daemon))});\n`);
    chmodSync(join(bin, "codex"), 0o755);
    return { methods, bin, env: { PATH: `${bin}:${process.env.PATH}`, CODEX_THREAD_ID: threadId } };
  }

  return { root, revision, version, cli, options, fixtureDaemon, stop: () => stops.splice(0).forEach((stop) => stop()) };
}
