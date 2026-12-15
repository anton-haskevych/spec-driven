import { checkQuestion } from "./pickup-question";
import { cachedInstalledPath } from "./installed-commands";
import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { systemRunner } from "../core/run";
import { claimRef } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { trackingReads, type Motion } from "./file-tracking";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { firstStartMarker, marker } from "./installed-file-proof-catalogs";
import { sdkFirstStart } from "./installed-sdk-first-start";
import { rejectedFilePush } from "./installed-file-rejection";
import { consecutiveFilePhases, laterPhasePilot } from "./installed-later-phase";
import { managedClaudeFirstStart } from "./claude-managed-request-trial";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { fixture } from "./managed-entry";
import { copyCandidateFiles } from "./packaged-entry-fixture";

export function installer(socket: string, home: string, cwd: string, root: string, version: string,
  observed?: (method: string) => void, receiver?: string) {
  const id = "spec-driven@isolated";
  const plugin = { name: "spec-driven", id, localVersion: version, installed: true, enabled: true,
    disabledReason: null, availability: "AVAILABLE" };
  const skills = ["spec", "spec-execute", "spec-handoff"].map(name => ({
    path: join(root, "skills", name, "SKILL.md"), name: "spec-driven:" + name, pluginId: id, enabled: true,
  }));
  const methods = new Set<string>();
  const server = Bun.serve({ unix: socket, fetch(request, server) {
    return server.upgrade(request) ? undefined : new Response("no", { status: 400 });
  }, websocket: { message(ws, frame) {
    const request = JSON.parse(String(frame));
    if (request.id === undefined) return;
    const { id, method, params } = request;
    if (method !== "initialize") methods.add(method);
    if (method !== "initialize") observed?.(method);
    const requested = params.cwds?.[0];
    const result = method === "initialize" ? { codexHome: home }
      : params.cwds?.length !== 1 || !requested || (requested !== cwd && requested !== receiver) ? null
      : method === "plugin/installed" ? { marketplaces: [{ name: "isolated", plugins: [plugin] }], marketplaceLoadErrors: [] }
      : method === "skills/list" && params.forceReload ? { data: [{ cwd: requested, skills, errors: [] }] } : null;
    ws.send(JSON.stringify({ id, result }));
  } } });
  return { methods, stop: () => server.stop(true) };
}

function clonedPilot(repo: TestRepo, docs: "main" | "branch") {
  const { target: { branch } } = fixture(repo, docs);
  const pilot = repo.clone("pilot");
  pilot.git("switch", "-q", "--track", "origin/" + branch);
  return { pilot, branch, qa: realpathSync(repo.root) };
}

export async function installedFileCases(repo: TestRepo, docs: "main" | "branch",
  setupPilot?: "consecutive" | "new-phase" | "claude-next" | "sdk-next" | "rejected" | ((repo: TestRepo) => { pilot: WorkingCopy; branch: string; qa: string; motion: Motion })) {
  const tracking = typeof setupPilot === "function" ? setupPilot(repo) : undefined;
  const later = typeof setupPilot === "string" && setupPilot !== "rejected";
  const { pilot, branch, qa } = tracking ?? (later ? laterPhasePilot(repo, setupPilot !== "consecutive") : clonedPilot(repo, docs));
  const remote = (...args: string[]) => pilot.git("--git-dir", join(qa, "origin.git"), ...args);
  const initial = remote("show-ref");
  const main = remote("rev-parse", "main");
  const home = join(realpathSync(repo.root), "home");
  mkdirSync(home);
  const codexHome = join(qa, "installer");
  const claudeHome = join(qa, "claude-installer");
  const socket = join(realpathSync(repo.root), "i.sock");
  const root = join(codexHome, "candidate");
  const claude = join(claudeHome, "candidate");
  mkdirSync(claudeHome);
  copyCandidateFiles(root);
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const { revision, version } = assets.value;
  await checkInstalledRestart(pilot, home, assets.value, async host => {
    const { bin, cwd, replies } = host;
    let sessionId = host.sessionId;
    renameSync(join(home, "claude-package"), claude);
    const listing = [{ id: "spec-driven@spec-driven-marketplace", enabled: true, version, installPath: claude, scope: "user" }];
    writeFileSync(join(bin, "claude"), `#!/bin/sh
[ "$CLAUDE_CONFIG_DIR" = "${claudeHome}" ] && [ "$*" = "plugin list --json" ] || exit 99
for marker in .git/spec-board/entry-*.json.handoff; do
  [ -f "$marker" ] && [ ! -d .git/spec-board/handoff-intents ] && : > "$HOME/claude-after-marker"
done
echo '${JSON.stringify(listing)}'
`);
    const ps = join(bin, "ps");
    const fixturePs = readFileSync(ps);
    writeFileSync(ps, '#!/bin/sh\nexec "' + Bun.which("ps") + '" "$@"\n');
    replies["skills/list"] = null;
    writeFileSync(join(home, "wrong-version"), "configured catalog must not be used");
    const turns: { id: string; status: string; items: unknown[] }[] = [];
    replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns,
      threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
    replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
      data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
    });
    const observation = tracking && trackingReads(cwd, home, replies, sessionId, tracking.motion);
    const peer = setupPilot === "sdk-next" ? join(qa, "peer") : undefined;
    const catalog = installer(socket, codexHome, cwd, root, version, observation?.observed, peer);
    function turn(text: string, skill?: string) {
      const previous = turns.at(-1);
      if (previous) previous.status = "completed";
      const selected = skill ? [{ type: "skill", name: "spec-driven:" + skill, path: join(root, "skills", skill, "SKILL.md") }] : [];
      const id = String(turns.length);
      turns.push({ id, status: "inProgress", items: [{ id: "request-" + id, type: "userMessage", content: [{ type: "text", text }, ...selected] }] });
    }
    function reply(question: string, text: string) {
      checkQuestion(question, text, "2");
      turns.at(-1)!.items.push({ id: "q-" + turns.length, type: "agentMessage", phase: "final_answer", text: question });
      turn(text);
    }
    const email = tracking ? "proof@example.invalid" : "spec-tests@example.com";
    const env = {
      HOME: home, TMPDIR: home, PATH: cachedInstalledPath(bin),
      GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: email,
    };
    const setup = [codexHome, socket, claudeHome, revision, qa];
    const script = join(root, "skills/spec/tools/tests/installed-file-proof.ts");
    async function invoke(args: string[], expected = 0, dir = cwd) {
      const command = [process.execPath, script, ...setup, ...args];
      const child = Bun.spawn(tracking ? ["/bin/sh", "-c", 'umask 077; exec "$@"', "file-proof", ...command] : command, {
        cwd: dir, stdout: "pipe", stderr: "pipe", env: { ...env, CODEX_THREAD_ID: sessionId,
          ...(dir === peer && { PROOF_FIRST_START: "1" }) }, timeout: 130000,
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, out + err).toBe(expected);
      if (expected === 86) return;
      const response: Awaited<ReturnType<typeof runCoordinationRequest>> = JSON.parse(out);
      if (!response.ok && !expected) throw Error(response.reason);
      return response.ok ? response.value : undefined;
    }
    function nextSession(dir = cwd) {
      sessionId = crypto.randomUUID();
      turns.length = 0;
      replies["thread/loaded/list"] = { data: [sessionId], nextCursor: null };
      replies["thread/read"] = { thread: { ...nativeThread(sessionId, dir).thread, turns,
        threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
      return sessionId;
    }
    async function receiveInClaude() {
      if (!peer) return managedClaudeFirstStart(repo, branch);
      const copy = repo.clone("peer");
      copy.git("switch", "-q", "--track", "origin/" + branch);
      expect(realpathSync(copy.dir)).toBe(peer);
      nextSession(peer);
      turn("restart writers", "spec");
      const restart = ["restart", "writers"];
      await invoke(restart, 1, peer);
      writeFileSync(join(qa, ".spec-driven-first-start-proof"), firstStartMarker);
      const proposal = await invoke(restart, 0, peer);
      if (proposal?.kind !== "question") throw Error("missing receiver activation question");
      reply(proposal.finalAnswer, "Yes, activate");
      expect((await invoke(["reply", ...restart], 0, peer))?.kind).toBe("writers");
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      writeFileSync(ps, fixturePs);
      const session = crypto.randomUUID();
      writeFileSync(host.sessionPath, JSON.stringify({ ...host.session, sessionId: session, cwd: peer, status: "busy" }));
      await sdkFirstStart({ copy, cwd: peer, qa, home, bin, claude, version, session, branch, remote, env: {
        ...env, PROOF_FIRST_START: "1", PROOF_SOURCE: "sdk", PROOF_ROOT: qa, PROOF_SOCKET: socket, PROOF_REVISION: revision,
        PROOF_CLAUDE_HOME: claudeHome, PROOF_CODEX_HOME: codexHome,
      } });
    }
    try {
      const restart = ["restart", "writers"];
      turn("restart writers", "spec");
      if (!setupPilot) await invoke(restart, 1);
      writeFileSync(join(qa, ".spec-driven-file-proof"), marker);
      if (!setupPilot) {
        await invoke(["--stop-after-acceptance", ...restart], 1);
        await invoke([...restart, "--approved"], 1);
      }
      expect(remote("show-ref")).toBe(initial);
      const activation = await invoke(restart);
      if (activation?.kind !== "question") throw Error("missing restart");
      reply(activation.finalAnswer, "Yes, activate");
      expect((await invoke(["reply", ...restart]))?.kind).toBe("writers");
      if (later) {
        await consecutiveFilePhases({ pilot, bin, qa, cwd, remote, invoke, turn, reply,
          runner: { run: (argv, options) => systemRunner.run(argv, { ...options, env: { ...env, ...options?.env } }) },
          ...((setupPilot === "claude-next" || setupPilot === "sdk-next") && { receiveInClaude }), nextSession,
        }, setupPilot !== "consecutive");
        return;
      }
      const target = ["alpha", "1"];
      turn("alpha 1", "spec-execute");
      expect(await invoke(["execute", ...target])).toMatchObject({ kind: "working", plan: "files" });
      const claim = claimRef("alpha", "1");
      const held = remote("rev-parse", claim);
      expect(JSON.parse(remote("log", "-1", "--format=%B", claim))).toMatchObject({ ref: { id: sessionId }, workspace: cwd });
      pilot.write("src/alpha.ts", "approved change\n");
      if (tracking) pilot.git("commit", "--only", "-qm", "Complete the fixture change", "--", "src/alpha.ts");
      else pilot.commitAll("work");
      const note = "Continue from " + docs + " publication.\n";
      const path = "docs/specs/alpha/in-flight/phase-1.md";
      turn("alpha 1", "spec-handoff");
      const handoff = ["handoff", ...target];
      expect((await invoke([...handoff, "--save-note", note]))?.kind).toBe("note-saved");
      pilot.git("commit", "-m", "handoff note", "--only", "--", path);
      const head = pilot.git("rev-parse", "HEAD");
      const proposal = await invoke(handoff);
      if (proposal?.kind !== "publication") throw Error("missing publication");
      expect(proposal.finalAnswer).toContain(JSON.stringify(note));
      expect(proposal.finalAnswer).toContain(head);
      reply(proposal.finalAnswer, "Yes, publish and hand off");
      const confirm = ["reply", ...handoff];
      const interrupted = ["--stop-after-acceptance", ...confirm];
      const rejected = setupPilot === "rejected" && await rejectedFilePush({ pilot, qa, branch, docs, remote, invoke, turn, reply,
        question: proposal.finalAnswer, note });
      if (docs === "main" && !rejected) {
        if (tracking?.motion === "occupant") {
          const before = remote("show-ref");
          expect(await invoke(interrupted, 1)).toBeUndefined();
          observation?.verify();
          expect(remote("show-ref")).toBe(before);
          expect(remote("rev-parse", claim)).toBe(held);
          expect(existsSync(join(cwd, claimPath))).toBeTrue();
          return;
        }
        await invoke(interrupted, 86);
        observation?.verify();
        expect(remote("rev-parse", branch)).toBe(head);
        expect(remote("show", "main:" + path)).toBe(note.trim());
        expect(remote("rev-parse", claim)).toBe(held);
      } else if (!rejected) await invoke(interrupted, 1);
      expect(await invoke(confirm)).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
      if (rejected) await rejected();
      expect(remote("rev-parse", branch)).toBe(head);
      expect(remote("show", branch + ":" + path)).toBe(note.trim());
      expect(remote("for-each-ref", claim)).toBe("");
      expect(existsSync(join(cwd, claimPath))).toBeFalse();
      if (docs === "main") {
        expect(remote("diff", "--name-only", main, "main")).toBe(path);
        expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
      } else {
        expect(remote("rev-parse", "main")).toBe(main);
        expect(remote("for-each-ref", RECORD_REF)).toBe("");
      }
      const before = remote("show-ref");
      writeFileSync(ps, fixturePs);
      writeFileSync(host.sessionPath, JSON.stringify({ ...host.session, sessionId: crypto.randomUUID(), status: "busy" }));
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      const tools = join(claude, "skills/spec/tools");
      const child = Bun.spawn([process.execPath, "--preload", join(tools, "tests/installed-file-proof-claude.ts"),
        join(tools, "spec.ts"), "context", "-"], {
        cwd, stdout: "pipe", stderr: "pipe", stdin: Buffer.from("resume alpha 1\n"), timeout: 120000,
        env: { ...env, PROOF_CODEX_HOME: codexHome, PROOF_SOCKET: socket, PROOF_CLAUDE_HOME: claudeHome,
          PROOF_REVISION: revision, PROOF_ROOT: qa },
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, out + err).toBe(0);
      expect(out).toContain("Stage A");
      expect(out).toContain(note.trim());
      expect(remote("show-ref")).toBe(before);
      expect([...catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
    } finally { catalog.stop(); }
  });
}
