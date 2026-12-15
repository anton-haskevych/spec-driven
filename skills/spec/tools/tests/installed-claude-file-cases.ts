import { expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { inspectCandidate } from "../runtime/codex/candidate";
import { claimPath } from "./claims-managed-fixture";
import { cachedFixtureGit, cachedInstalledPath } from "./installed-commands";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { answer, type Action } from "./installed-claude-file-stream";
import { resumeAfterClaude } from "./installed-claude-file-receiver";
import { recoverAfterBoth } from "./installed-claude-file-rebind";
import { installer } from "./installed-file-proof-cases";
import { rejectFeature as refuseFeature } from "./installed-file-rejection";
import { marker, parallelMarker } from "./installed-file-proof-catalogs";
import { parallelPilot, parallelProgress } from "./installed-parallel-handoff";
import { joinedReceiver } from "./installed-joined-receiver";
import { pendingNote, traceJoinedPushes } from "./installed-joined-recovery";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { replaceHeldPair } from "./installed-held-replacement";
import { fixture } from "./managed-entry";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { task } from "./record-factories";
import { joinedFixture } from "./shared-handoff";

export async function installedClaudeFiles(repo: TestRepo, docs: "main" | "branch",
  mode?: "retry" | "rejected" | "lost" | "restore" | { joined: Runner; reverse?: true; loseNote?: true; loseFeature?: true;
    rejectFeature?: true; parallel?: true; published?: true | "mixed" }) {
  const rejected = mode === "rejected";
  const interrupted = mode === "retry" || rejected;
  const lost = mode === "lost" || mode === "restore";
  const joined = typeof mode === "object";
  const reverse = joined && mode.reverse;
  const loseNote = joined && mode.loseNote;
  const parallel = joined && mode.parallel ? parallelPilot(repo, mode.joined) : undefined;
  const peer = parallel && realpathSync(parallel.peer.dir);
  const { target: { branch } } = parallel ?? (joined
    ? joinedFixture(repo, mode.joined, false, [task(), task({ id: "1.2", text: "Check the continuation" }),
      ...(reverse ? [task({ id: "1.3", text: "Verify the result" })] : [])], docs)
    : fixture(repo, docs));
  const pilot = repo.clone("pilot");
  pilot.git("switch", "-q", "--track", "origin/" + branch);
  if (reverse) {
    pilot.write("src/alpha.ts", "Published starting work\n");
    pilot.commitAll("publish initial task evidence");
    pilot.git("push", "-q", "origin", branch);
  }
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const main = remote("rev-parse", "main");
  const root = realpathSync(repo.root);
  const home = join(root, "home");
  const installerHome = join(root, "codex-installer");
  const socket = join(root, "i.sock");
  const claudeHome = join(root, "claude-installer");
  const codex = join(installerHome, "package");
  const claude = join(claudeHome, "package");
  mkdirSync(home);
  mkdirSync(claudeHome);
  writeFileSync(join(root, ".spec-driven-file-proof"), marker);
  if (parallel) writeFileSync(join(root, ".spec-driven-parallel-proof"), parallelMarker);
  copyCandidateFiles(codex);
  const assets = inspectCandidate(codex);
  if (!assets.ok) throw Error(assets.reason);
  const { version, revision } = assets.value;
  await checkInstalledRestart(pilot, home, assets.value, async host => {
    const { cwd, bin, replies, sessionPath } = host;
    renameSync(join(home, "claude-package"), claude);
    const listing = [{ id: "spec-driven@spec-driven-marketplace", enabled: true, version, installPath: claude, scope: "user" }];
    writeFileSync(join(bin, "claude"), `#!/bin/sh
[ "$CLAUDE_CONFIG_DIR" = "${claudeHome}" ] && [ "$*" = "plugin list --json" ] || exit 99
echo '${JSON.stringify(listing)}'
`);
    replies["skills/list"] = null;
    writeFileSync(join(home, "wrong-version"), "ignore configured catalog");
    const catalog = installer(socket, installerHome, cwd, codex, version, undefined, peer);
    const setup = [installerHome, socket, claudeHome, revision, root];
    const env = {
      ...(parallel && { PROOF_PARALLEL: "1" }),
      HOME: home, TMPDIR: home, PATH: cachedInstalledPath(bin),
      GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
    };
    async function invoke(argv: string[], vars: Record<string, string>, stdin?: string, denied: boolean | 86 = false, dir = cwd) {
      const proc = Bun.spawn([process.execPath, ...argv], {
        cwd: dir, stdin: stdin ? Buffer.from(stdin) : "ignore", stdout: "pipe", stderr: "pipe", timeout: 150_000, env: { ...env, ...vars },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, err + out).toBe(denied === 86 ? 86 : denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return result;
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    const script = join(codex, "skills/spec/tools/tests/installed-file-proof.ts");
    function codexTurn(id: string, text: string, current = codex, dir = cwd) {
      const skill = { type: "skill", name: "spec-driven:spec", path: join(current, "skills/spec/SKILL.md") };
      const message = { id: "in", type: "userMessage", content: [skill, { type: "text", text }] };
      const turns: { id: string; status: string; items: unknown[] }[] = [{ id: "first", status: "inProgress", items: [message] }];
      replies["thread/loaded/list"] = { data: [id], nextCursor: null };
      replies["thread/read"] = { thread: { ...nativeThread(id, dir).thread, turns,
        threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });
      return turns;
    }
    async function restart(dir: string, principal: string) {
      const turn = codexTurn(principal, "restart writers", codex, dir);
      const start = await invoke([script, ...setup, "restart", "writers"], { CODEX_THREAD_ID: principal }, undefined, false, dir);
      if (typeof start.finalAnswer !== "string") throw Error("missing restart proposal");
      turn[0]!.status = "completed";
      turn[0]!.items.push({ id: "ask", type: "agentMessage", phase: "final_answer", text: start.finalAnswer });
      turn.push({ id: "reply", status: "inProgress", items: [{ id: "approve", type: "userMessage",
        content: [{ type: "text", text: "Yes, activate" }] }] });
      expect((await invoke([script, ...setup, "reply", "restart", "writers"], { CODEX_THREAD_ID: principal }, undefined, false, dir)).kind).toBe("writers");
    }
    try {
      await restart(cwd, host.sessionId);
      if (peer) {
        const before = refs();
        const flag = join(root, ".spec-driven-parallel-proof");
        const second = crypto.randomUUID();
        codexTurn(second, "restart writers", codex, peer);
        writeFileSync(flag, "unmarked");
        await invoke([script, ...setup, "restart", "writers"], { CODEX_THREAD_ID: second }, undefined, true, peer);
        writeFileSync(flag, parallelMarker);
        expect(existsSync(join(peer, ".git/spec-board/writer-floor.json"))).toBeFalse();
        expect(refs()).toBe(before);
        await restart(peer, second);
      }

      const sender = crypto.randomUUID();
      const pushes = join(home, "pushes");
      const sends = () => existsSync(pushes) ? readFileSync(pushes, "utf8").trimEnd().split("\n") : [];
      const rejectFeature = reverse && mode.rejectFeature;
      const published = reverse && mode.published;
      const rejectClaude = joined && !reverse && mode.rejectFeature;
      if (rejectFeature || rejectClaude || published) traceJoinedPushes(bin, pushes, cwd, repo.origin);
      const previous = reverse && await joinedReceiver({
        pilot, cwd, branch, note: "Previous.\n", fresh: sender, turns: codexTurn(sender, "resume alpha 1"), root: codex, remote, main,
        ...(rejectFeature && { reject: { origin: repo.origin, sends } }),
        ...(published && { published }),
        run: (args, deny = false) => invoke([script, ...setup, ...args], { CODEX_THREAD_ID: sender }, undefined, deny),
      });
      if (reverse && !previous) throw Error("missing original Codex publication");
      if (rejectFeature) return;
      const id = crypto.randomUUID();
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      writeFileSync(sessionPath, JSON.stringify({ ...host.session, sessionId: id, status: "busy" }));
      const folder = join(home, ".claude/projects/-pilot");
      mkdirSync(folder, { recursive: true });
      const transcript = join(folder, id + ".jsonl");
      const init = { type: "system", subtype: "init", cwd, session_id: id,
        plugins: [{ name: "spec-driven", source: "spec-driven@inline", path: claude, version }] };
      writeFileSync(join(root, "claude-init.json"), JSON.stringify(init));
      const tools = join(claude, "skills/spec/tools");
      const argv = ["--preload", join(tools, "tests/installed-claude-file.ts"), join(tools, "spec.ts"), "context", "-"];
      const common = { PROOF_SOURCE: "sdk", PROOF_CLAUDE_HOME: claudeHome, PROOF_CODEX_HOME: installerHome,
        PROOF_SOCKET: socket, PROOF_REVISION: revision, PROOF_ROOT: root, ...(joined && { PROOF_PLAN: "joined" }) };
      async function receive() {
        replies["thread/loaded/list"] = { data: [], nextCursor: null };
        writeFileSync(sessionPath, JSON.stringify({ ...host.session, sessionId: crypto.randomUUID(), status: "busy" }));
        const command = [process.execPath, "--preload", join(tools, "tests/installed-file-proof-claude.ts"),
          join(tools, "spec.ts"), "context", "-"];
        const child = Bun.spawn(command, { cwd, env: { ...env, ...common }, stdin: Buffer.from("resume alpha 1"),
          stdout: "pipe", stderr: "pipe", timeout: 90_000 });
        const [pack, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, err + pack).toBe(0);
        return pack;
      }
      let parentUuid: string | null = null;
      function record<T extends object>(row: T) {
        const uuid = crypto.randomUUID();
        const entry = { ...row, uuid, parentUuid, sessionId: id, cwd, isSidechain: false, entrypoint: "sdk-cli" };
        appendFileSync(transcript, JSON.stringify(entry) + "\n");
        parentUuid = uuid;
        return { ...row, uuid, session_id: id };
      }
      function user(content: string) {
        const message = { role: "user", content };
        record({ type: "user", message, turnOrigin: "sdk", rowSource: "local", promptSource: "sdk" });
        return { type: "user", message };
      }
      const final = (text: string) => record({ type: "assistant", message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] } });
      const feature = joined && mode.loseFeature ? join(home, "accepted") : undefined;
      if (loseNote || feature) traceJoinedPushes(bin, pushes, cwd, repo.origin, feature);
      async function step(action: Action, advance?: () => Promise<void>) {
        const text = (action === "resume" || action === "update" ? action : "handoff") + " alpha 1";
        const request = user(text);
        const tool = record({ type: "assistant", message: { role: "assistant", content: [
          { type: "tool_use", name: "Bash", id: crypto.randomUUID(), input: { command: argv.join(" ") } },
        ] } });
        const before = refs();
        const call = (step: string, denied = false, evidence = published ? "src/claude.ts" : "src/codex.ts") => invoke(argv, {
          ...common, PROOF_ACTION: action, PROOF_STEP: step,
          ...(feature && action === "publish" && step === "confirm" && { PROOF_LOSE_JOINED_FEATURE_REPLY: "1" }),
          ...(action === "update" && { PROOF_TASK: parallel ? "1.1" : "1.2", PROOF_EVIDENCE: parallel ? "src/alpha.ts" : evidence }),
        }, text, denied);
        if (action === "retry") {
          if (rejected) {
            const git = join(cwd, ".git");
            const proofs = readdirSync(git).filter(name => name.startsWith("spec-driven-handoff-rejected-"));
            expect(proofs).toHaveLength(1);
            const proof = join(git, proofs[0]!);
            const saved = join(root, "saved-rejection");
            renameSync(proof, saved);
            await call("preview", true);
            writeFileSync(proof, "0".repeat(64));
            await call("preview", true);
            renameSync(saved, proof);
          }
          const old = join(root, "claude-handoff.json");
          const grant = readFileSync(old, "utf8");
          writeFileSync(old, "{}");
          await call("preview", true);
          writeFileSync(old, grant);
          const original = readFileSync(sessionPath, "utf8");
          writeFileSync(sessionPath, JSON.stringify({ ...host.session, sessionId: crypto.randomUUID(), status: "busy" }));
          await call("preview", true);
          writeFileSync(sessionPath, original);
          for (const ref of ["refs/heads/main", "refs/heads/" + branch]) {
            const tip = remote("rev-parse", ref);
            const other = remote("commit-tree", tip + "^{tree}", "-p", tip, "-m", "changed history");
            remote("update-ref", ref, other, tip);
            await call("preview", true);
            remote("update-ref", ref, tip, other);
          }
          const previous = readFileSync(join(cwd, path), "utf8");
          pilot.write(path, "other note\n");
          await call("preview", true);
          pilot.write(path, previous);
          expect(sends()).toHaveLength(rejected ? 1 : 0);
          expect(refs()).toBe(before);
        }
        if (action === "reconcile" || action === "retry-feature") {
          const original = join(root, "claude-publish.json");
          const bytes = readFileSync(original);
          writeFileSync(original, "{}");
          await call("preview", true);
          writeFileSync(original, bytes);
          writeFileSync(join(root, "claude-note.md"), "Different note.\n");
          await call("preview", true);
          writeFileSync(join(root, "claude-note.md"), note);
          expect(refs()).toBe(before);
        }
        const proposed = await call("preview");
        if (typeof proposed.question !== "string") throw Error("expected controlled question");
        expect(proposed.question).toContain(answer[action]);
        if (action === "publish" && published === "mixed") {
          for (const part of [remote("rev-parse", branch), pilot.git("rev-parse", "HEAD"), "src/claude-extra.ts"])
            expect(proposed.question).toContain(part);
          expect(proposed.question).not.toContain("src/claude.ts");
          expect(proposed.question).not.toContain("No feature commits will be sent.");
        } else if (action === "publish" && published) expect(proposed.question).toContain("No feature commits will be sent.");
        if (parallel && action === "publish") expect(proposed.question).toContain(remote("rev-parse", RECORD_REF));
        if (action === "reconcile" || action === "retry-feature") {
          expect(proposed.question).toContain("without resending it at " + remote("rev-parse", RECORD_REF));
          expect(proposed.question).toContain(JSON.stringify(note));
          if (action === "retry-feature") {
            expect(proposed.question).toContain("rejected");
            expect(proposed.question).not.toContain(answer.publish);
          }
        }
        expect(refs()).toBe(before);
        const assistant = final(proposed.question);
        const result = { type: "result", session_id: id, result: proposed.question, is_error: false };
        const reply = user(answer[action]);
        const approval = { action, approved: true, head: pilot.git("rev-parse", "HEAD"), request, tool, assistant, result, reply };
        const file = join(root, "claude-" + action + ".json");
        if (action === "retry") {
          expect(proposed.question).toContain("one new send");
          expect(proposed.question).toContain(JSON.stringify(note));
          expect(proposed.question.includes("Origin rejected")).toBe(rejected);
          if (rejected) expect(proposed.question).toContain("Retry only origin/" + branch + " from " + remote("rev-parse", branch));
          writeFileSync(file, readFileSync(join(root, "claude-handoff.json")));
          await call("confirm", true);
          expect(sends()).toHaveLength(rejected ? 1 : 0);
        }
        if (!mode || !["resume", "file-note", "handoff"].includes(action)) {
          writeFileSync(file, JSON.stringify({ ...approval, result: { ...result, result: "different" } }));
          await call("confirm", true);
          expect(refs()).toBe(before);
        }
        writeFileSync(file, JSON.stringify(approval));
        if (action === "retry" && rejected) {
          const claim = claimRef("alpha", "1");
          const lease = remote("rev-parse", claim);
          remote("update-ref", "-d", claim, lease);
          await call("confirm", true);
          remote("update-ref", claim, lease, "");
          expect(refs()).toBe(before);
          expect(sends()).toHaveLength(1);
        }
        if (action === "retry-feature") {
          const latest = remote("rev-parse", RECORD_REF);
          const other = remote("commit-tree", latest + "^{tree}", "-p", latest, "-m", "newer board");
          remote("update-ref", RECORD_REF, other, latest);
          await call("confirm", true);
          expect(remote("rev-parse", RECORD_REF)).toBe(other);
          remote("update-ref", RECORD_REF, latest, other);
          expect(refs()).toBe(before);
        }
        if (advance) {
          expect(action).toBe("publish");
          await advance();
          const latest = refs();
          expect(latest).not.toBe(before);
          await call("confirm", true);
          expect(refs()).toBe(latest);
          final("Board changed. Request a fresh handoff approval.");
          return { kind: "stale" };
        }
        if (action === "update" && previous) {
          expect(proposed.question).toContain(pilot.git("rev-parse", "HEAD") + " on origin/" + branch
            + " · " + (published ? "src/claude.ts" : "src/codex.ts"));
          await call("confirm", true, "src/other.ts");
          expect(refs()).toBe(before);
        }
        if (action === "handoff" && interrupted) {
          if (rejected) {
            const allow = refuseFeature(repo.origin);
            await call("confirm", true);
            allow();
          } else await invoke(argv, { ...common, PROOF_ACTION: action, PROOF_STEP: "confirm", PROOF_STOP_BEFORE_SEND: "1" }, text, true);
          await call("confirm", true);
          final("Publication interrupted. Keep the claim.");
          return { kind: "interrupted" };
        }
        if (action === "publish" && loseNote) {
          const failed = await invoke(argv, { ...common, PROOF_ACTION: action, PROOF_STEP: "confirm",
            PROOF_LOSE_JOINED_NOTE_REPLY: "1" }, text, true);
          expect(failed.reason).toContain("reconcile");
          final("Keep the claim and reconcile the accepted note.");
          return { kind: "pending-note" };
        }
        if (action === "publish" && rejectClaude) {
          const allow = refuseFeature(repo.origin);
          await call("confirm", true);
          allow();
          await call("confirm", true);
          final("Keep the joined note and claim. The feature push was refused.");
          return { kind: "rejected" };
        }
        const completed = await call("confirm");
        if (action === "retry" || action === "update" || action === "retry-feature") {
          const after = refs();
          await call("confirm", true);
          expect(refs()).toBe(after);
        }
        final(String(completed.kind));
        return completed;
      }
      if (joined && docs === "branch") {
        const before = refs();
        const path = "docs/specs/alpha/in-flight/phase-1.md";
        const phase = remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1"));
        expect(JSON.parse(phase).handoff.note).toBe("Previous.\n");
        for (const ref of [branch, "main"]) expect(remote("show", ref + ":" + SETTINGS_FILE)).toContain("docs: branch");
        const text = "resume alpha 1";
        user(text);
        const { PROOF_PLAN, ...file } = common;
        for (const config of [common, file])
          await invoke(argv, { ...config, PROOF_ACTION: "resume", PROOF_STEP: "preview" }, text, true);
        unlinkSync(sessionPath);
        const fresh = crypto.randomUUID();
        codexTurn(fresh, text);
        for (const prefix of [["--joined"], []]) {
          const failed = await invoke([script, ...setup, ...prefix, "resume", "alpha", "1"], { CODEX_THREAD_ID: fresh }, undefined, true);
          expect(failed.status).toBe("blocked");
        }
        expect(refs()).toBe(before);
        expect(remote("for-each-ref", claimRef("alpha", "1"))).toBe("");
        expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
        expect(existsSync(join(cwd, claimPath))).toBeFalse();
        expect(existsSync(join(cwd, path))).toBeFalse();
        expect(readdirSync(join(cwd, ".git/spec-board")).filter(name => name.startsWith("entry-"))).toBeEmpty();
        expect(pilot.git("status", "--porcelain")).toBe("");
        return;
      }
      const pickup = await step("resume");
      expect(pickup.kind).toBe("working");
      const held = refs();
      expect(held).toContain(claimRef("alpha", "1"));
      if (parallel && peer) {
        expect(pickup.pack).toContain("Continue A.");
        expect(await step("update")).toMatchObject({ kind: "updated", task: "1.1", complete: false });
        pilot.write("src/claude.ts", "export const phase = 1;\n");
        pilot.commitAll("parallel phase 1 work");
        const note = "Claude completed its parallel work.\n";
        writeFileSync(join(root, "claude-note.md"), note);
        let check: Awaited<ReturnType<typeof parallelProgress>> | undefined;
        const result = await step("publish", async () => {
          check = await parallelProgress({
            pilot, peer: parallel.peer, main, claude: id, codex: sender, root: codex, remote,
            turns: codexTurn(sender, "resume alpha 2", codex, peer),
            run: (args, deny = false) => invoke([script, ...setup, "--joined", ...args],
              { CODEX_THREAD_ID: sender }, undefined, deny, peer),
          });
          replies["thread/loaded/list"] = { data: [], nextCursor: null };
        });
        if (!check || result.kind !== "stale") throw Error("stale approval was not refused");
        check.stale();
        expect(await step("publish")).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
        check.closed(note);
        return;
      }
      if (previous) {
        expect(pickup.pack).toContain(previous.note.trim());
        expect(pickup.pack).toContain(previous.task.evidence);
        const claim = claimRef("alpha", "1");
        const lease = remote("rev-parse", claim);
        const mirror = readFileSync(join(cwd, claimPath), "utf8");
        expect(JSON.parse(mirror)).toMatchObject({ ref: legacyClaudeRef(id), originClaimSha: lease });
        const handed = JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1"))).handoff;
        if (published) {
          pilot.write("src/claude.ts", "Claude work\n");
          pilot.commitAll("Claude published after pickup");
          pilot.git("push", "-q", "origin", branch);
        }
        expect(await step("update")).toMatchObject({ kind: "updated", task: "1.2", complete: false });
        expect(remote("rev-parse", claim)).toBe(lease);
        expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(mirror);
        expect(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1"))).handoff).toEqual(handed);
      }
      const claudeSource = pilot.git("rev-parse", "HEAD");
      if (published === "mixed") {
        pilot.write("src/claude-extra.ts", "Claude local work\n");
        pilot.commitAll("Claude follow-up after task evidence");
      } else if (!published) {
        pilot.write(reverse ? "src/claude.ts" : "src/alpha.ts", "Claude work\n");
        pilot.commitAll("feature work");
      }
      const note = "Continue Claude's " + (joined ? "joined" : docs) + " work.\n";
      const path = "docs/specs/alpha/in-flight/phase-1.md";
      writeFileSync(join(root, "claude-note.md"), note);
      if (joined) {
        const check = (loseNote || feature || rejectClaude) && pendingNote({ cwd, branch, remote, sends }, legacyClaudeRef(id), note);
        let publication = await step("publish");
        if (check && feature) {
          const head = pilot.git("rev-parse", "HEAD");
          const landed = check.accepted(feature, head);
          expect(publication).toMatchObject({ accepted: { branch, head, board: landed, note: phaseDocPath("alpha", "1") } });
          check.completed(landed);
        }
        else if (check && rejectClaude) {
          expect(publication.kind).toBe("rejected");
          const work = pilot.git("rev-parse", "HEAD");
          const landed = check.pending(work);
          expect(readFileSync(join(repo.origin, "attempts"), "utf8")).toBe(
            remote("rev-parse", branch) + " " + work + " refs/heads/" + branch + "\n");
          publication = await step("retry-feature");
          check.completed(landed, true);
        }
        else if (check) {
          expect(publication.kind).toBe("pending-note");
          const landed = check.pending();
          publication = await step("reconcile");
          check.completed(landed);
        }
        expect(publication).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
        unlinkSync(sessionPath);
        const fresh = crypto.randomUUID();
        const turns = codexTurn(fresh, "resume alpha 1");
        const run = (args: string[], deny = false) => invoke([script, ...setup, ...args], { CODEX_THREAD_ID: fresh }, undefined, deny);
        if (rejectClaude) {
          const finished = refs();
          const read = await run(["--joined", "resume", "alpha", "1"]);
          expect(read.kind).toBe("orientation");
          expect(read.commentary).toContain(note.trim());
          expect(remote("rev-parse", branch)).toBe(pilot.git("rev-parse", "HEAD"));
          expect(refs()).toBe(finished);
          return;
        }
        if (previous) {
          const finished = refs();
          const evidence = (published ? claudeSource : previous.head) + " on origin/" + branch
            + " · " + (published ? "src/claude.ts" : "src/codex.ts");
          const features = sends().filter(line => line.includes("--atomic") || line.includes("refs/heads/"));
          if (published === "mixed") {
            expect(features).toHaveLength(2);
            for (const [index, from, to] of [[0, previous.source, previous.head], [1, claudeSource, pilot.git("rev-parse", "HEAD")]] as const) {
              expect(features[index]).toContain("--force-with-lease=refs/heads/" + branch + ":" + from);
              expect(features[index]).toEndWith("origin " + to + ":refs/heads/" + branch);
            }
            expect(remote("show", branch + ":src/followup.ts")).toBe("Codex local work");
            expect(remote("show", branch + ":src/claude-extra.ts")).toBe("Claude local work");
          } else if (published) expect(features).toBeEmpty();
          const actor = { ref: legacyClaudeRef(id) };
          const phase = JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1")));
          expect(phase).toMatchObject({ tasks: [previous.task, { id: "1.2", done: true, doneBySession: actor, evidence },
            { id: "1.3", done: false }], handoff: { note, actor } });
          const read = await run(["--joined", "resume", "alpha", "1"]);
          expect(read.kind).toBe("orientation");
          expect(read.published).toEqual({ tip: remote("rev-parse", RECORD_REF), spec: "alpha", phase: "1", planVersion: 1,
            tasks: phase.tasks, handoff: phase.handoff });
          for (const text of ["plan v1", "WIP (2/3)", "1.3 Verify the result", note.trim()])
            expect(read.commentary).toContain(text);
          expect(refs()).toBe(finished);
          expect(remote("rev-parse", "main")).toBe(main);
          expect(remote("rev-parse", branch)).toBe(pilot.git("rev-parse", "HEAD"));
          expect(remote("show", branch + ":src/claude.ts")).toBe("Claude work");
          expect(remote("for-each-ref", claimRef("alpha", "1"))).toBe("");
          expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
          expect(existsSync(join(cwd, claimPath))).toBeFalse();
          expect(existsSync(join(cwd, path))).toBeFalse();
          expect(pilot.git("status", "--porcelain")).toBe("");
          expect([...catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
          return;
        }
        await joinedReceiver({ pilot, cwd, branch, note, sender: id, fresh, turns, root: codex, remote, main, run,
          ...(feature && { feature: { sends, file: feature } }),
          ...(loseNote && { loss: {
            sends,
            confirm: (args: string[]) => invoke([script, ...setup, "--joined", "reply", ...args],
              { CODEX_THREAD_ID: fresh, PROOF_LOSE_JOINED_NOTE_REPLY: "1" }, undefined, true),
          } }),
          receive,
        });
        expect([...catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
        return;
      }
      expect((await step("file-note")).kind).toBe("note-saved");
      expect(readFileSync(join(cwd, path), "utf8")).toBe(note);
      expect(pilot.git("status", "--porcelain")).toBe("M " + path);
      expect(refs()).toBe(held);
      pilot.git("commit", "-m", "separate note", "--only", "--", path);
      const closed = { kind: "closed", verdict: { kind: "unopened", branch } };
      if (mode) {
        const git = cachedFixtureGit();
        if (!git) throw Error("missing local Git");
        writeFileSync(join(bin, "git"), [
          "#!/bin/sh", 'if test "$1" = "push"; then echo "$*" >> "' + pushes + '"; fi',
          'exec "' + git + '" "$@"',
        ].join("\n"), { mode: 0o755 });
      }
      if (interrupted) {
        const state = join(cwd, ".git/spec-board");
        const claim = claimRef("alpha", "1");
        const lease = remote("rev-parse", claim);
        const board = docs === "main" ? remote("rev-parse", RECORD_REF) : null;
        const head = pilot.git("rev-parse", "HEAD");
        const update = [remote("rev-parse", branch), head, "refs/heads/" + branch].join(" ");
        const attempts = () => readFileSync(join(repo.origin, "attempts"), "utf8").trim().split("\n");
        const bytes = readFileSync(join(cwd, claimPath), "utf8");
        expect(await step("handoff")).toEqual({ kind: "interrupted" });
        expect(refs()).toBe(held);
        expect(sends()).toHaveLength(rejected ? 1 : 0);
        if (rejected) expect(attempts()).toEqual([update]);
        expect(pilot.git("rev-parse", "HEAD")).toBe(head);
        expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(bytes);
        const intents = join(state, "handoff-intents");
        const snapshot = () => readdirSync(intents).map(name => [name, readFileSync(join(intents, name), "utf8")]);
        expect(existsSync(intents)).toBe(rejected);
        const original = rejected ? snapshot() : undefined;
        if (original) expect(original).toHaveLength(1);
        const marker = readdirSync(state).find(name => name.endsWith(".handoff"));
        if (!marker) throw Error("no pre-send marker");
        const saved = readFileSync(join(state, marker), "utf8");
        expect(JSON.parse(saved)).toMatchObject({ claude: { turn: expect.any(String), digest: expect.any(String) } });
        expect(await step("retry")).toMatchObject(closed);
        expect(readFileSync(join(state, marker), "utf8")).toBe(saved);
        if (original) {
          expect(attempts()).toEqual([update, update]);
          expect(snapshot()).toEqual(original);
        }
        expect(sends().filter(line => line.includes("--atomic"))).toHaveLength(rejected ? 2 : 1);
        expect(sends().filter(line => line.includes("--force-with-lease=" + claim + ":" + lease))).toHaveLength(1);
        if (board) {
          expect(sends().filter(line => line.includes("--force-with-lease=" + RECORD_REF + ":" + board))).toHaveLength(1);
          expect(remote("diff", "--name-status", board, RECORD_REF)).toBe("D\t" + sessionDocPath(legacyClaudeRef(id)));
        } else expect(remote("for-each-ref", RECORD_REF)).toBe("");
        expect(sends()).toHaveLength((board ? 3 : 2) + Number(rejected));
      } else expect(await step("handoff")).toMatchObject(closed);
      expect(remote("rev-parse", branch)).toBe(pilot.git("rev-parse", "HEAD"));
      expect(remote("show", branch + ":" + path)).toBe(note.trim());
      expect(refs()).not.toContain(claimRef("alpha", "1"));
      expect(existsSync(join(cwd, claimPath))).toBeFalse();
      if (docs === "main") {
        expect(remote("diff", "--name-only", main, "main")).toBe(path);
        expect(remote("show", "main:" + path)).toBe(note.trim());
        expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
      } else expect(remote("rev-parse", "main")).toBe(main);
      unlinkSync(sessionPath);
      const fresh = crypto.randomUUID();
      const receiving = codexTurn(fresh, "resume alpha 1");
      const finished = refs();
      const publishedSends = sends();
      const read = await invoke([script, ...setup, "resume", "alpha", "1"], { CODEX_THREAD_ID: fresh });
      expect(read.kind).toBe("orientation");
      expect(read.commentary).toContain(note.trim());
      expect(read.finalAnswer).toContain(docs === "main" ? "Yes, sync" : "start shared execution");
      expect(refs()).toBe(finished);
      expect(sends()).toEqual(publishedSends);
      expect(existsSync(join(cwd, claimPath))).toBeFalse();
      if (mode) {
        await resumeAfterClaude({
          docs, lost, pilot, cwd, root: codex, branch, note, path, sender: id, fresh,
          read, turns: receiving, remote, sends,
          ...(mode === "restore" && { replacement: () => replaceHeldPair({
            cwd, claude, codex, revision, bin, refs, sends,
            refuse: next => invoke([script, installerHome, socket, claudeHome, next, root, "handoff", "alpha", "1"],
              { CODEX_THREAD_ID: fresh }, undefined, true),
            async differentSession() {
              const original = { ...replies };
              const other = crypto.randomUUID();
              codexTurn(other, "handoff alpha 1");
              try {
                for (const actor of [other, fresh]) {
                  const denied = await invoke([script, ...setup, "handoff", "alpha", "1"], { CODEX_THREAD_ID: actor }, undefined, true);
                  expect(denied.status).toBe(actor === other ? "blocked" : "reconcile");
                }
              } finally { Object.assign(replies, original); }
            },
          }) }),
          async duringLease(change, check) {
            const original = replies["thread/read"];
            let changed = false;
            replies["thread/read"] = () => {
              if (!changed && existsSync(join(cwd, ".git/spec-board/workspace.lock"))) {
                changed = true;
                change();
              }
              return original;
            };
            try {
              await check();
              expect(changed).toBeTrue();
            } finally { replies["thread/read"] = original; }
          },
          run: (args, denied = false) => invoke([script, ...setup, ...args], { CODEX_THREAD_ID: fresh }, undefined, denied),
          async stopAfterFeature(args) {
            const command = [script, ...setup, "--stop-after-feature", ...args];
            const actor = { CODEX_THREAD_ID: fresh };
            if (mode === "restore") {
              const before = refs();
              const count = sends().length;
              const flag = join(root, ".spec-driven-file-proof");
              writeFileSync(flag, "different trial");
              await invoke(command, actor, undefined, true);
              writeFileSync(flag, marker);
              await invoke(command, { ...actor, GIT_CONFIG_NOSYSTEM: "0" }, undefined, true);
              const expected = readFileSync(join(cwd, path), "utf8");
              pilot.write(path, "Different local note.\n");
              await invoke(command, actor, undefined, true);
              pilot.write(path, expected);
              expect(refs()).toBe(before);
              expect(sends()).toHaveLength(count);
            }
            return invoke(command, actor, undefined, 86);
          },
          async displaced() {
            writeFileSync(sessionPath, JSON.stringify({ ...host.session, sessionId: id, status: "busy" }));
            try {
              const text = "handoff alpha 1";
              user(text);
              for (const action of ["file-note", "handoff", "retry"]) {
                await invoke(argv, { ...common, PROOF_ACTION: action, PROOF_STEP: "preview" }, text, true);
              }
            } finally { unlinkSync(sessionPath); }
          },
        });
        if (interrupted && docs === "branch") {
          const returned = refs();
          const count = sends().length;
          const pack = await receive();
          expect(pack).toContain("Stage A");
          expect(pack).toContain(remote("show", branch + ":" + path));
          expect(refs()).toBe(returned);
          expect(sends()).toHaveLength(count);
          expect(existsSync(join(cwd, claimPath))).toBeFalse();
        } else if (interrupted) await recoverAfterBoth({ cwd, bin, installerHome, version, root, claudeHome, claude, codex, revision, path, refs, sends, codexTurn, invoke });
      }
      expect([...catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
    } finally { catalog.stop(); }
  });
}
