import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runNativeClaim, type NativeClaim, type NativeClaimApproval } from "../runtime/codex/native-claim";
import { nativeThread } from "./codex-fixture";
import { createContextFixture } from "./context-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { packagedFixture } from "./packaged-entry-fixture";
import { createTree } from "./tree";

interface Invocation {
  request: NativeClaim;
  approval?: NativeClaimApproval | false;
}

export async function invoke({ request, approval }: Invocation) {
  let observed: NativeClaimApproval | undefined;
  const result = await runNativeClaim(request, async scope => {
    observed = scope;
    return approval === false ? { ok: false, reason: "declined" } : { ok: true, value: approval ?? scope };
  });
  return { result, observed };
}

export async function checkNativeClaim(repo: TestRepo) {
  const tree = createTree("native-claim-");
  const context = createContextFixture();
  try {
    const pilot = repo.clone("initiator");
    const cwd = realpathSync(pilot.dir);
    cpSync(join(context.project, "docs"), join(cwd, "docs"), { recursive: true });
    pilot.commitAll("checkout phases");
    pilot.git("push", "origin", "main");
    const home = realpathSync(tree.root);
    const { root, revision, version } = packagedFixture(tree, pilot, repo);
    await checkInstalledRestart(pilot, home, { root, revision, version }, "host");
    const state = join(cwd, ".git/spec-board");
    const floor = join(state, "writer-floor.json");
    const baseline = readFileSync(floor, "utf8");
    const mirror = join(state, "claims/checkout#2.json");
    const refs = () => pilot.git("ls-remote", "--refs", "origin", "refs/spec-claims/*");
    const id = "direct";
    const pluginId = "spec-driven@spec-driven-marketplace";
    const plugin = { id: pluginId, name: "spec-driven", installed: true, enabled: true,
      availability: "AVAILABLE", disabledReason: null, localVersion: version };
    const skills = ["spec", "spec-execute", "spec-handoff", "spec-status"].map(name =>
      ({ name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md"), pluginId, enabled: true }));
    const skill = { type: "skill", name: skills[1]!.name, path: skills[1]!.path };
    const text = { type: "text", text: "Take checkout phase 2" };
    const turn = { id: "turn", status: "inProgress", items: [{ type: "userMessage", id: "user", content: [skill, text] }] };
    const thread = { ...nativeThread(id, cwd).thread, status: { type: "active", activeFlags: [] }, turns: [turn] };
    const loaded = [id];
    const replies: Record<string, unknown> = {
      initialize: { codexHome: join(home, ".codex") },
      "plugin/installed": { marketplaces: [{ name: "spec-driven-marketplace", plugins: [plugin] }], marketplaceLoadErrors: [] },
      "skills/list": { data: [{ cwd, skills, errors: [] }] },
      "thread/loaded/list": { data: loaded, nextCursor: null },
      "thread/turns/list": { data: [turn], nextCursor: null },
    };
    let steer = false;
    const socket = join(home, "r.sock");
    rmSync(socket, { force: true });
    const server = Bun.serve({ unix: socket,
      fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
      websocket: { message(ws, frame) {
        const { id: call, method, params } = JSON.parse(String(frame));
        if (call === undefined) return;
        if (steer && method === "thread/read" && params.includeTurns && existsSync(mirror + ".lock")) text.text = "Wait";
        const result = method === "thread/read" ? params.threadId === id ? { thread } : nativeThread(params.threadId, cwd)
          : replies[method];
        ws.send(JSON.stringify({ id: call, result }));
      } },
    });
    async function run(request: NativeClaim, approval?: Invocation["approval"]): ReturnType<typeof invoke> {
      const entry = join(root, "skills/spec/tools/tests/native-claim-fixture.ts");
      const script = "const f = await import(process.argv[1]); console.log(JSON.stringify(await f.invoke(JSON.parse(process.argv[2]))));";
      const child = Bun.spawn([process.execPath, "-e", script, entry, JSON.stringify({ request, approval })], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
          HOME: home, TMPDIR: home, PATH: join(home, "bin") + ":" + process.env.PATH, CODEX_THREAD_ID: id,
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
          GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
        },
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      assert.equal(code, 0, err + out);
      assert(!out.includes(text.text));
      assert(!existsSync(mirror + ".lock") && !existsSync(join(state, "workspace.lock")));
      return JSON.parse(out);
    }
    try {
      const target = { spec: "checkout", phase: "2" };
      const take = { action: "take", ...target } as const;
      const declined = await run(take, false);
      assert(!declined.result.ok && declined.observed);
      const scope = declined.observed;
      assert.equal(scope.executionPath, skill.path);
      assert.equal(scope.selectionId, turn.id);
      assert.equal(scope.cwd, cwd);
      assert.deepEqual(scope.own, { source: LOCAL_CODEX, id });
      assert.deepEqual(scope.holder, { user: "fixture", host: hostname() });
      assert.deepEqual(scope.operation, { ...take, generation: JSON.parse(baseline).generation });
      text.text = "Same turn, new instruction";
      const replay = await run(take, scope);
      assert(!replay.result.ok && replay.observed && replay.observed.binding !== scope.binding);
      loaded.push("other");
      const occupied = await run(take);
      assert(!occupied.result.ok && !occupied.observed);
      loaded.pop();
      steer = true;
      const interrupted = await run(take);
      assert(!interrupted.result.ok && interrupted.observed);
      assert.equal(text.text, "Wait");
      steer = false;
      assert(!existsSync(mirror));
      assert.equal(refs(), "");
      text.text = "Take checkout phase 2";
      assert.deepEqual((await run(take)).result, { ok: true, value: "taken" });
      const claim = readFileSync(mirror, "utf8");
      const remote = refs();
      assert(remote.includes("refs/spec-claims/checkout/2"));
      const preview = { action: "preview", for: "release", ...target } as const;
      assert(!(await run(preview)).result.ok);
      skill.name = skills[2]!.name;
      skill.path = skills[2]!.path;
      turn.id = "handoff";
      text.text = "Release checkout phase 2";
      const inspected = await run(preview);
      const result = inspected.result;
      assert(result.ok && typeof result.value === "object" && result.value.local && result.value.remote, JSON.stringify(result));
      assert.equal(result.value.remote.sha, remote.split("\t")[0]);
      const release = { action: "release", ...target, expected: result.value } as const;
      assert(!(await run(release, inspected.observed)).result.ok);
      const stale = structuredClone(release);
      Object.assign(stale.expected.local!.record, { extra: "changed since preview" });
      assert(!(await run(stale)).result.ok);
      assert.equal(readFileSync(mirror, "utf8"), claim);
      assert.equal(refs(), remote);
      assert.deepEqual((await run(release)).result, { ok: true, value: "released" });
      assert.equal(refs(), "");
      assert(!existsSync(mirror));
      assert.equal(readFileSync(floor, "utf8"), baseline);
      rmSync(floor);
      assert(!(await run(preview)).result.ok);
      assert(!existsSync(floor));
    } finally { server.stop(true); }
  } finally { context.cleanup(); tree.cleanup(); }
}
