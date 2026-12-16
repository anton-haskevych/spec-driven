import { expect } from "bun:test";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { own, slug } from "./planning-fixture";

export const DISCONNECT = Symbol("disconnect before reply");

export function serve(unix: string, codexHome: string, read: (method: string, params: Record<string, unknown>) => unknown) {
  const methods = new Set<string>();
  const server = Bun.serve({ unix,
    fetch(req, server) { return server.upgrade(req) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: { async message(ws, frame) {
      const { id, method, params } = JSON.parse(String(frame));
      if (id === undefined) return;
      if (method !== "initialize") methods.add(method);
      const result = method === "initialize" ? { codexHome } : await read(method, params);
      if (result === DISCONNECT) return ws.terminate();
      ws.send(JSON.stringify({ id, result }));
    } },
  });
  return { methods, stop: () => server.stop(true) };
}

function recordDaemon(home: string, socketPath: string) {
  const daemon = { status: "running", socketPath, cliVersion: "0.177.1", appServerVersion: "0.177.3" };
  writeFileSync(join(home, "codex"), `#!/bin/sh
[ "$*" = "app-server daemon version" ] || exit 97
echo '${JSON.stringify(daemon)}'
`, { mode: 0o755 });
}

export function livePackage(repo: TestRepo, pilot: WorkingCopy) {
  const home = realpathSync(repo.root);
  const installer = join(home, "installer");
  mkdirSync(join(home, ".codex"));
  const root = join(installer, "plugins/cache/isolated/spec-driven/candidate");
  const cwd = realpathSync(pilot.dir);
  const original = realpathSync(repo.dir);
  copyCandidateFiles(root);
  const assets = inspectCandidate(root);
  const source = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok || !source.ok) throw Error("Missing candidate");
  expect(assets.value.revision).toBe(source.value.revision);
  const { revision, version } = assets.value;
  const plugin = { id: "spec-driven@isolated", name: "spec-driven", enabled: true, installed: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skill = { name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md"), enabled: true, pluginId: plugin.id };
  const prepSkill = { ...skill, name: "spec-driven:spec-prep", path: join(root, "skills/spec-prep/SKILL.md") };
  const socket = join(home, "i.sock");
  const socketPath = join(home, "s.sock");
  recordDaemon(home, socketPath);
  const catalog = serve(socket, installer, (method, params) => {
    if (!Array.isArray(params.cwds) || params.cwds.length !== 1 || params.cwds[0] !== cwd) return;
    if (method === "plugin/installed") return { marketplaces: [{ name: "isolated", plugins: [plugin] }], marketplaceLoadErrors: [] };
    if (method === "skills/list" && params.forceReload === true) return { data: [{ cwd, skills: [skill, prepSkill], errors: [] }] };
  });
  async function invoke(step: object, options: { env?: Record<string, string>; pin?: string; endpoint?: string;
    script?: "review-live" | "planning-request"; original?: string; receiver?: string } = {}) {
    const { env, pin = revision, endpoint = socket } = options;
    const script = options.script === "planning-request"
      ? join(root, "skills/spec/tools/runtime/codex/planning-request.ts")
      : join(root, "skills/spec/tools/tests", (options.script ?? "planning-live") + ".ts");
    const args = options.receiver ? ["--receiver", options.receiver] : [installer, endpoint, pin, options.original ?? original, slug];
    return runScript(script, args, step, env);
  }
  async function runScript(script: string, args: string[], step: object, env?: Record<string, string>, directory = cwd) {
    const child = Bun.spawn([process.execPath, script, ...args], {
      cwd: directory, stdin: Buffer.from(JSON.stringify(step)), stdout: "pipe", stderr: "pipe", timeout: 60_000,
      env: { HOME: home, TMPDIR: home, PATH: home + ":" + process.env.PATH, CODEX_THREAD_ID: own,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com", ...env },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { out: out.trimEnd(), error, code };
  }
  return { home, root, cwd, installer, socketPath, skill, prepSkill, plugin, catalog, invoke, serve, revision, original, runScript };
}
