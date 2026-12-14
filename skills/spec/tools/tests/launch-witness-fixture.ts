import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { confirmLaunchWitness } from "../runtime/codex/launch-witness";
import { connectProbeRpc } from "../runtime/codex/probe-rpc";
import type { terminalProofFixture } from "./terminal-proof-fixture";
import { createTree } from "./tree";

type Acknowledged = ReturnType<typeof terminalProofFixture> & { ack: Parameters<typeof confirmLaunchWitness>[0] };

export async function checkLaunchWitness(setup: (socket: string) => { state: string; acknowledged(): Promise<Acknowledged> }) {
  const tree = createTree("proof-");
  try {
    const home = realpathSync(tree.root);
    const socket = join(home, "w.sock");
    const attempt = setup(socket);
    const { state } = attempt;
    const { ack, message, thread, turn, canonical, plugin, delivery } = await attempt.acknowledged();
    const { cwd, installation } = ack.target;
    const witness = join(state, "launch-witness-" + ack.id + ".json");
    const pending = pendingInteractiveLaunches(state);
    const daemon = { socketPath: socket, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
    const stdout = JSON.stringify(daemon);
    writeFileSync(join(home, "codex"), "#!/bin/sh\n[ \"$*\" = 'app-server daemon version' ] || exit 97\necho '" + stdout + "'\n", { mode: 0o755 });
    const requested = new Set<string>();
    const server = Bun.serve({ unix: socket,
      fetch(req, server) { return server.upgrade(req) ? undefined : new Response("bad handshake", { status: 400 }); },
      websocket: { message(ws, raw) {
        const { id, method, params } = JSON.parse(String(raw));
        requested.add(method);
        if (id === undefined) return;
        const results: Record<string, unknown> = {
          initialize: { codexHome: join(home, ".codex") },
          "thread/read": { thread: { ...thread, turns: params.includeTurns ? [{ ...turn, items: [message.item] }] : [] } },
          "thread/turns/list": { data: [turn], nextCursor: null },
          "thread/items/list": { data: [message], nextCursor: null },
          "plugin/installed": { marketplaces: [{ name: "fixture", plugins: [plugin] }], marketplaceLoadErrors: [] },
          "skills/list": { data: [{ cwd, skills: [canonical], errors: [] }] },
        };
        ws.send(JSON.stringify({ id, result: results[method] }));
      } },
    });
    async function receive(threadId: string) {
      const script = "const m = await import(process.argv[1]); console.log(JSON.stringify(await m.recordLaunchWitness()));";
      const child = Bun.spawn([process.execPath, "-e", script, join(installation.root, "skills/spec/tools/runtime/codex/launch-witness.ts")], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 12_000,
        env: { HOME: home, TMPDIR: home, PATH: home + ":" + process.env.PATH, CODEX_THREAD_ID: threadId,
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      });
      const [out, error, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(status, error).toBe(0);
      return JSON.parse(out);
    }
    const confirm = () => confirmLaunchWitness(ack, {
      runner: { async run() { return { code: 0, stdout, stderr: "" }; } },
      connect: endpoint => connectProbeRpc({ url: "ws+unix://" + endpoint, expectedHome: join(home, ".codex"),
        experimentalApi: true, timeoutMs: 2_000 }, () => {}),
    });
    try {
      expect((await confirm()).ok).toBeFalse();
      expect((await receive("another")).ok).toBeFalse();
      const original = message.item.content;
      message.item.content = [{ type: "text", text: "resume wrong 1" }, { type: "skill", name: "spec", path: installation.skill }];
      expect((await receive(thread.id)).ok).toBeFalse();
      message.item.content = original;
      expect(existsSync(witness)).toBeFalse();
      expect(await receive(thread.id)).toEqual({ ok: true, value: true });
      const saved = readFileSync(witness, "utf8");
      expect(saved).not.toContain("Fresh interactive spec session");
      expect(saved).not.toContain('"params"');
      writeFileSync(witness, saved.replace(ack.id, crypto.randomUUID()));
      expect((await confirm()).ok).toBeFalse();
      writeFileSync(witness, saved);
      message.item.id = "replacement";
      expect((await confirm()).ok).toBeFalse();
      message.item.id = "user";
      canonical.enabled = false;
      expect((await confirm()).ok).toBeFalse();
      canonical.enabled = true;
      expect(pendingInteractiveLaunches(state)).toEqual(pending);
      expect(readFileSync(witness, "utf8")).toBe(saved);
      expect(await confirm()).toEqual({ ok: true, value: { kind: "observed", root: delivery.root, status: "busy" } });
      expect(existsSync(witness)).toBeFalse();
      expect((await confirm()).ok).toBeFalse();
      expect([...requested].sort()).toEqual(["initialize", "initialized", "plugin/installed", "skills/list",
        "thread/items/list", "thread/read", "thread/turns/list"]);
    } finally { server.stop(true); }
  } finally { tree.cleanup(); }
}
