import { expect } from "bun:test";
import { mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { messages } from "./claude-sdk-fixture";
import { SPEC } from "./join-fixtures";
import type { ReviewStep } from "./managed-review-approval";

export async function installedClaudeReview(repo: TestRepo, runner: Runner) {
  await withBoardPilot(repo, runner, async setup => {
    const { cwd, session, replies, root, pilot, claude, version, codex } = setup;
    using native = mkdtempDisposableSync(join(tmpdir(), "spec-review-native-"));
    const home = realpathSync(native.path);
    const sessions = join(home, ".claude/sessions");
    mkdirSync(sessions, { recursive: true });
    const sessionPath = join(sessions, session.pid + ".json");
    replies.initialize = { codexHome: join(home, ".codex") };
    const [installer, socket, claudeHome, revision] = setup.args;
    const id = crypto.randomUUID();
    const head = pilot.git("rev-parse", "HEAD");
    const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
    const before = refs();
    const busy = JSON.stringify({ ...session, sessionId: id, status: "busy" });
    writeFileSync(sessionPath, busy);
    replies["thread/loaded/list"] = { data: [], nextCursor: null };
    const folder = join(home, ".claude/projects/-pilot");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, id + ".jsonl");
    const transcript = messages(file, cwd, id);
    const init = { type: "system", subtype: "init", cwd, session_id: id,
      plugins: [{ name: "spec-driven", source: "spec-driven@inline", path: claude, version }] };
    writeFileSync(join(root, "claude-init.json"), JSON.stringify(init));
    const tools = join(claude, "skills/spec/tools");
    const argv = [process.execPath, "--preload", join(tools, "tests/installed-claude-review.ts"), join(tools, "spec.ts"), "context", "-"];
    const text = "review " + SPEC;
    const evidence = () => [file, sessionPath].map(path => [statSync(path, { bigint: true }).ctimeNs, readFileSync(path, "utf8")]);
    async function invoke(step: ReviewStep, denied = false, overrides: Record<string, string> = {}) {
      const original = evidence();
      const proc = Bun.spawn(argv, { cwd, stdin: Buffer.from(text), stdout: "pipe", stderr: "pipe", timeout: 45_000,
        env: { ...setup.env, HOME: home, PROOF_ROOT: root, PROOF_SOURCE: "sdk", PROOF_CLAUDE_HOME: claudeHome,
          PROOF_CODEX_HOME: installer, PROOF_SOCKET: socket, PROOF_REVISION: revision, PROOF_STEP: step, ...overrides } });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, out + err).toBe(denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.proof !== "controlled-sdk" || result.ok !== !denied) throw Error(out);
      expect(refs()).toBe(before);
      expect(pilot.git("status", "--porcelain")).toBe("");
      expect(evidence()).toEqual(original);
      if (denied) {
        expect(result).not.toHaveProperty("value");
        return result;
      }
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    let request = transcript.user(text);
    for (const [step, action, answer] of [
      ["plan", "accept-plan", "Yes, accept this published plan"],
      ["invite", "invite-review", "Yes, invite a fresh Codex reviewer"],
    ] as const) {
      const call = transcript.bash(argv.join(" "));
      const preview = await invoke(step);
      const question = preview.question;
      if (typeof question !== "string") throw Error("missing question");
      expect(question).toContain(answer);
      expect(question).toContain(head);
      call.finish(question);
      const assistant = transcript.final(question);
      const result = { type: "result", session_id: id, is_error: false, result: question };
      const reply = transcript.user(answer);
      const grant = { action, approved: true, head, request, tool: call.call, assistant, result, reply };
      const path = join(root, "claude-" + action + ".json");
      writeFileSync(path, JSON.stringify(grant));
      request = reply;
    }
    const confirm = transcript.bash(argv.join(" "));
    const nativeHome = join(home, ".claude");
    expect(await readPickupTurns(nativeHome, cwd, id, AbortSignal.timeout(5_000))).toBeUndefined();
    await invoke("confirm", true, { CLAUDE_CONFIG_DIR: nativeHome });
    await invoke("confirm", true, { PROOF_CLAUDE_HOME: nativeHome });
    await invoke("confirm", true, { CLAUDE_CODE_SESSION_ID: crypto.randomUUID() });
    writeFileSync(sessionPath, JSON.stringify({ ...session, sessionId: id, status: "idle" }));
    await invoke("confirm", true);
    writeFileSync(sessionPath, busy);
    for (const path of [nativeHome, sessions, file]) {
      renameSync(path, path + ".real");
      symlinkSync(path + ".real", path);
      await invoke("confirm", true);
      unlinkSync(path);
      renameSync(path + ".real", path);
    }
    const flag = join(root, ".spec-driven-file-proof");
    renameSync(flag, flag + ".off");
    await invoke("confirm", true);
    renameSync(flag + ".off", flag);
    const first = join(root, "claude-accept-plan.json");
    renameSync(first, first + ".off");
    await invoke("confirm", true);
    renameSync(first + ".off", first);
    const second = join(root, "claude-invite-review.json");
    const grant = parseJson(await Bun.file(second).text());
    if (!isRecord(grant)) throw Error("missing grant");
    writeFileSync(second, JSON.stringify({ ...grant, tool: confirm.call }));
    await invoke("confirm", true);
    writeFileSync(second, JSON.stringify(grant));
    const invitation = await invoke("confirm");
    expect(invitation.entry).toEqual({ cwd, revision, skill: join(codex, "skills/spec/SKILL.md"), request: { mode: "review", name: SPEC } });
    expect(invitation.input).toEqual([{ type: "text", text: expect.stringContaining(head) }]);
    expect((await invoke("confirm", true)).reason).toContain("reconcile its pickup");
  });
}
