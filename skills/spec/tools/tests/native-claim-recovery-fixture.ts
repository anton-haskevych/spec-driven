import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Reservation } from "../claims/managed";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import type { CandidateAssets } from "../runtime/codex/candidate";
import { runNativeClaim, type NativeClaim } from "../runtime/codex/native-claim";
import { recoverNativeClaim, runRecoverableNativeClaim } from "../runtime/codex/native-claim-recovery";
import { nativeThread } from "./codex-fixture";
import type { WorkingCopy } from "./git-repo";
import { cachedFixtureGit } from "./installed-commands";
import { checkInstalledRestart } from "./installed-restart-fixture";

type Mode = "start" | "recover" | "ordinary";
type Reply = Result<string | true | Reservation>;

export function invoke(request: NativeClaim, mode: Mode): Promise<Reply> {
  const approve: Parameters<typeof runNativeClaim>[1] = async value => ({ ok: true, value });
  if (mode === "ordinary") return runNativeClaim(request, approve);
  assert(request.action !== "preview");
  return (mode === "recover" ? recoverNativeClaim : runRecoverableNativeClaim)(request, approve);
}

export async function checkNativeRecovery(pilot: WorkingCopy, home: string, assets: CandidateAssets, action: "take" | "release") {
  const cwd = realpathSync(pilot.dir);
  const { root, version } = assets;
  pilot.commitAll("checkout phases");
  pilot.git("push", "origin", "main");
  await checkInstalledRestart(pilot, home, assets, "activate");
  const state = join(cwd, ".git/spec-board");
  const floor = join(state, "writer-floor.json");
  const original = readFileSync(floor, "utf8");
  const mirror = join(state, "claims/checkout#2.json");
  const ref = "refs/spec-claims/checkout/2";
  const tip = () => pilot.git("ls-remote", "--refs", "origin", ref);
  const bin = join(home, "bin");
  const git = cachedFixtureGit() ?? assert.fail("fixture needs Git");
  const gitEnv = {
    HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, FIXTURE_GIT: git, GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
    GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
  };
  const pushes = join(home, "pushes");
  writeFileSync(join(bin, "git"), `#!/bin/sh
if [ "$1" = push ]; then
  echo "$@" >> "$HOME/pushes"
  "$FIXTURE_GIT" "$@" || exit 2
  if [ "$LOSE_REPLY" = yes ]; then exit 1; fi
  exit 0
fi
exec "$FIXTURE_GIT" "$@"
`, { mode: 0o755 });
  const pluginId = "spec-driven@spec-driven-marketplace";
  const plugin = { id: pluginId, name: "spec-driven", installed: true, enabled: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skills = ["spec", "spec-execute", "spec-handoff"].map(name =>
    ({ name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md"), pluginId, enabled: true }));
  const id = "recovery";
  const text = { type: "text", text: "Reserve checkout phase two" };
  const skill = { type: "skill", name: skills[1]!.name, path: skills[1]!.path };
  const turn = { id: "execute", status: "inProgress", items: [{ id: "input", type: "userMessage", content: [skill, text] }] };
  const thread = { ...nativeThread(id, cwd).thread, status: { type: "active", activeFlags: [] }, turns: [turn] };
  const replies: Record<string, unknown> = {
    initialize: { codexHome: join(home, ".codex") },
    "plugin/installed": { marketplaces: [{ name: "spec-driven-marketplace", plugins: [plugin] }], marketplaceLoadErrors: [] },
    "skills/list": { data: [{ cwd, skills, errors: [] }] },
    "thread/loaded/list": { data: [id], nextCursor: null },
    "thread/read": { thread },
    "thread/turns/list": { data: [turn], nextCursor: null },
  };
  let steer = false;
  let afterRemoval: (() => void) | undefined;
  const socket = join(home, "r.sock");
  rmSync(socket, { force: true });
  const server = Bun.serve({ unix: socket,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: { message(ws, frame) {
      const { id: call, method, params } = JSON.parse(String(frame));
      if (call === undefined) return;
      if (steer && method === "thread/read" && params.includeTurns && existsSync(mirror + ".lock")) text.text = "Pause this request";
      if (afterRemoval && method === "thread/read" && existsSync(mirror + ".lock") && !existsSync(mirror)) {
        const replace = afterRemoval;
        afterRemoval = undefined;
        replace();
      }
      ws.send(JSON.stringify({ id: call, result: replies[method] }));
    } },
  });
  async function run(request: NativeClaim, mode: Mode, lose = false): Promise<Reply> {
    const entry = join(root, "skills/spec/tools/tests/native-claim-recovery-fixture.ts");
    const script = "const f = await import(process.argv[1]); console.log(JSON.stringify(await f.invoke(JSON.parse(process.argv[2]), process.argv[3])));";
    const child = Bun.spawn([process.execPath, "-e", script, entry, JSON.stringify(request), mode], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 50_000, env: {
        ...gitEnv, CODEX_THREAD_ID: id, LOSE_REPLY: lose ? "yes" : "no",
      },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    assert.equal(code, 0, err + out);
    assert(!out.includes(text.text));
    assert(!existsSync(mirror + ".lock") && !existsSync(join(state, "workspace.lock")));
    return JSON.parse(out);
  }
  const { nativeUpgrade } = await import("./upgrade-claims");
  const upgrade = await nativeUpgrade(pilot, "fresh-session", {
    run: (argv, options) => systemRunner.run(argv, { ...options, env: { ...gitEnv, ...options?.env } }),
  });
  const roots = [root, join(home, "claude-package")];
  function evict() {
    for (const path of roots) {
      renameSync(path, path + "-absent");
      assert(!existsSync(path));
    }
  }
  try {
    const target = { spec: "checkout", phase: "2" };
    const take = { action: "take", ...target } as const;
    async function handoff() {
      turn.id = "handoff";
      text.text = "Release checkout phase two";
      Object.assign(skill, { name: skills[2]!.name, path: skills[2]!.path });
      const preview = await run({ action: "preview", for: "release", ...target }, "ordinary");
      assert(preview.ok && typeof preview.value === "object" && preview.value.local && preview.value.remote);
      return { ...target, action: "release", expected: preview.value } as const;
    }
    let request: NativeClaim = take;
    if (action === "release") {
      assert.deepEqual(await run(take, "ordinary"), { ok: true, value: "taken" });
      request = await handoff();
      const active = readFileSync(mirror, "utf8");
      const claimed = tip();
      assert(claimed.endsWith("\t" + ref));
      evict();
      await upgrade.held();
      assert.equal(readFileSync(mirror, "utf8"), active);
      assert.equal(tip(), claimed);
      for (const path of roots) renameSync(path + "-absent", path);
      rmSync(pushes);
    }
    const local = () => existsSync(mirror) ? readFileSync(mirror, "utf8") : undefined;
    const before = local();
    assert(!(await run(request, "start", true)).ok);
    const remote = tip();
    assert.equal(remote.endsWith("\t" + ref), action === "take");
    assert.equal(local(), before);
    const log = () => readFileSync(pushes, "utf8").trim().split("\n");
    assert.equal(log().length, 1);
    const name = readdirSync(state).find(file => file.startsWith("native-claim-"));
    assert(name);
    const file = join(state, name);
    const saved = readFileSync(file, "utf8");
    assert(!saved.includes(text.text));
    async function refused(mode: Mode = "recover") {
      assert(!(await run(request, mode)).ok);
      assert.equal(local(), before);
      assert.equal(tip(), remote);
      assert.equal(log().length, 1);
    }
    await refused("start");
    writeFileSync(floor, JSON.stringify({ ...JSON.parse(original), generation: crypto.randomUUID() }));
    await refused();
    writeFileSync(floor, original);
    writeFileSync(file, "{}");
    await refused();
    writeFileSync(file, saved);
    if (action === "take") {
      const sha = remote.split("\t")[0]!;
      const record = JSON.parse(pilot.git("show", "-s", "--format=%B", sha));
      const replacement = pilot.git("commit-tree", pilot.git("rev-parse", sha + "^{tree}"), "-m",
        JSON.stringify({ ...record, claimGeneration: crypto.randomUUID() }));
      pilot.git("push", "--force-with-lease=" + ref + ":" + sha, "origin", replacement + ":" + ref);
      assert(!(await run(request, "recover")).ok);
      assert.equal(tip(), replacement + "\t" + ref);
      assert.equal(local(), undefined);
      pilot.git("push", "--force-with-lease=" + ref + ":" + replacement, "origin", sha + ":" + ref);
    } else {
      assert(before);
      writeFileSync(mirror, before + "\n");
      assert(!(await run(request, "recover")).ok);
      assert.equal(local(), before + "\n");
      writeFileSync(mirror, before);
    }
    const instruction = text.text;
    steer = true;
    await refused();
    assert.equal(text.text, "Pause this request");
    steer = false;
    text.text = instruction;
    const success = { ok: true, value: action === "take" ? "taken" : "released" };
    if (request.action === "release") {
      const prior = request.expected.remote;
      assert(prior);
      const replacement = pilot.git("commit-tree", pilot.git("rev-parse", prior.sha + "^{tree}"), "-m",
        JSON.stringify({ ...prior.document.record, claimGeneration: crypto.randomUUID() }));
      afterRemoval = () => pilot.git("push", "--force-with-lease=" + ref + ":", "origin", replacement + ":" + ref);
      assert(!(await run(request, "recover")).ok);
      assert.equal(afterRemoval, undefined);
      assert.equal(tip(), replacement + "\t" + ref);
      assert.equal(local(), undefined);
      assert.equal(readFileSync(file, "utf8"), saved);
      pilot.git("push", "--force-with-lease=" + ref + ":" + replacement, "origin", ":" + ref);
      const pending = join(state, "takeover-" + prior.sha + ".json");
      writeFileSync(pending, "unresolved");
      assert(!(await run(request, "recover")).ok);
      assert.equal(readFileSync(pending, "utf8"), "unresolved");
      assert.equal(readFileSync(file, "utf8"), saved);
      rmSync(pending);
    }
    assert.deepEqual(await run(request, "recover"), success);
    const recovered = local();
    if (action === "take") {
      assert(recovered);
      assert.equal(JSON.parse(recovered).originClaimSha, remote.split("\t")[0]);
    } else assert.equal(recovered, undefined);
    assert.deepEqual(await run(request, "recover"), success);
    assert.equal(local(), recovered);
    assert.equal(log().length, 1);
    assert.equal(tip(), remote);
    assert.equal(readFileSync(floor, "utf8"), original);
    const history = join(cwd, ".git/spec-driven-native-claim-history");
    if (action === "take") {
      const completed = readFileSync(file, "utf8");
      assert(!existsSync(join(history, name)));
      evict();
      await upgrade.held();
      assert.equal(local(), recovered);
      assert.equal(tip(), remote);
      assert.equal(readFileSync(file, "utf8"), completed);
      for (const path of roots) renameSync(path + "-absent", path);
      const release = await handoff();
      assert.deepEqual(await run(release, "start"), { ok: true, value: "released" });
      assert.equal(readFileSync(join(history, name), "utf8"), completed);
      assert.equal(readdirSync(history).length, 2);
      turn.id = "execute";
      text.text = instruction;
      Object.assign(skill, { name: skills[1]!.name, path: skills[1]!.path });
      assert(!(await run(take, "start")).ok);
      assert(!(await run(take, "recover")).ok);
      assert.equal(log().length, 2);
    } else {
      assert(before);
      assert.equal(JSON.parse(readFileSync(join(history, name), "utf8")).receipt, saved);
      writeFileSync(mirror, before);
      assert(!(await run(request, "recover")).ok);
      assert.equal(local(), before);
      rmSync(mirror);
      assert.equal(log().length, 1);
    }
    assert.equal(local(), undefined);
    assert.equal(tip(), "");
    assert.deepEqual(readdirSync(state).filter(path => path.startsWith("native-claim-")), []);
    evict();
    const archive = join(history, name);
    const archived = readFileSync(archive, "utf8");
    if (action === "release") {
      // Recreate the crash window between archiving the release and unlinking the active receipt.
      writeFileSync(file, saved);
      writeFileSync(archive, saved);
      await upgrade.held();
      assert.equal(readFileSync(file, "utf8"), saved);
      writeFileSync(archive, archived);
      writeFileSync(file, saved + "\n");
      await upgrade.held();
      assert.equal(readFileSync(file, "utf8"), saved + "\n");
      writeFileSync(file, saved);
      const pending = join(state, "native-claim-" + "f".repeat(64) + ".json");
      writeFileSync(pending, saved);
      await upgrade.held();
      assert.equal(readFileSync(file, "utf8"), saved);
      assert.equal(readFileSync(pending, "utf8"), saved);
      rmSync(pending);
    }
    await upgrade.rollback();
    assert.equal(readFileSync(archive, "utf8"), archived);
    assert(!existsSync(file));
    assert.equal(tip(), "");
    assert(existsSync(join(history, name)));
  } finally { server.stop(true); }
}
