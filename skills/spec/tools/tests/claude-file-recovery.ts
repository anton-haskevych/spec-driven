import { expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { GENERATION, type WriterInstallation } from "../runtime/writer-contract";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";

export async function checkClaudeFileRecovery(repo: TestRepo, docs: "main" | "branch") {
  const base = realpathSync(repo.root);
  const home = join(base, "next");
  mkdirSync(home);
  const root = join(home, "codex-package");
  renameSync(join(base, "candidate"), join(home, "old-claude"));
  renameSync(join(base, "peer-package"), root);
  appendFileSync(join(root, "skills/spec/SKILL.md"), "\nUpdated fixture.\n");
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const installed = assets.value;
  await checkInstalledRestart(repo, home, assets.value, async ({ cwd, sessionId, replies, bin }) => {
    const state = join(cwd, ".git/spec-board");
    const floor = join(state, "writer-floor.json");
    const read = (path: string) => readFileSync(path, "utf8");
    const previous = read(floor);
    expect(previous).not.toContain(installed.revision);
    const priorFloor: { generation: string; installations: WriterInstallation[] } = JSON.parse(previous);
    for (const { candidate } of priorFloor.installations) expect(existsSync(candidate.root)).toBeFalse();
    const files = readdirSync(state).filter(name => /^(entry-|release-)/.test(name));
    files.push(...readdirSync(join(state, "handoff-intents")).map(name => join("handoff-intents", name)));
    expect(files).toHaveLength(7);
    const snapshot = () => files.map(name => ({ name, text: existsSync(join(state, name)) ? read(join(state, name)) : null }));
    const receipts = snapshot();
    const refs = () => repo.git("ls-remote", "origin");
    const published = refs();
    const archiveDir = join(cwd, ".git/spec-driven-handoff-history");
    const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
    const user = { type: "userMessage", id: "request", content: [skill, { type: "text", text: "rebind writers" }] };
    const prompt = { id: "first", status: "inProgress", items: [user] };
    const question = { type: "agentMessage", id: "question", phase: "final_answer", text: "" };
    const answer = { type: "text", text: "Yes, rebind" };
    const reply = { id: "approval", status: "inProgress", items: [{ id: "second", type: "userMessage", content: [answer] }] };
    const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, threadSource: null, ephemeral: false };
    async function invoke(stage: "question" | "reply") {
      const turns = stage === "question" ? [prompt] : [{ ...prompt, status: "completed", items: [user, question] }, reply];
      replies["thread/read"] = { thread: { ...thread, turns } };
      replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
      const script = 'const api = await import(process.argv[1]); console.log(JSON.stringify(await api.nativeRebind(process.argv[2], "rebind")));';
      const child = Bun.spawn([process.execPath, "-e", script, join(root, "skills/spec/tools/runtime/codex/native-rebind.ts"), stage], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
          HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
          GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
          GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
        },
      });
      const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, out + errors).toBe(0);
      expect(existsSync(join(state, "workspace.lock"))).toBeFalse();
      const result: Result<string | true> = JSON.parse(out);
      return result;
    }
    const reject = async (stage: "question" | "reply") => {
      const before = snapshot();
      expect((await invoke(stage)).ok).toBeFalse();
      expect(read(floor)).toBe(previous);
      expect(existsSync(archiveDir)).toBeFalse();
      expect(snapshot()).toEqual(before);
    };
    const pin = receipts.find(row => row.name.endsWith(".claude-note"));
    if (!pin?.text) throw Error("missing Claude file note receipt");
    const marker = join(state, pin.name);
    unlinkSync(marker);
    await reject("question");
    writeFileSync(marker, pin.text + " ");
    await reject("question");
    writeFileSync(marker, pin.text);
    for (const { name, text } of receipts) {
      if (!text) throw Error("missing receipt");
      if (!name.endsWith(".success") && !name.startsWith("release-")) continue;
      const file = join(state, name);
      writeFileSync(file, text + " ");
      await reject("question");
      writeFileSync(file, text);
    }
    const preview = await invoke("question");
    if (!preview.ok || typeof preview.value !== "string") throw Error(preview.ok ? "missing question" : preview.reason);
    question.text = preview.value;
    expect(question.text).toContain("Yes, rebind");
    expect(read(floor)).toBe(previous);
    expect(snapshot()).toEqual(receipts);
    answer.text = "Yes, roll back";
    await reject("reply");
    answer.text = "Yes, rebind";
    writeFileSync(marker, JSON.stringify({ turn: "other-turn", digest: "f".repeat(64) }));
    await reject("reply");
    writeFileSync(marker, pin.text);
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const ref = "refs/heads/" + (docs === "main" ? "main" : "feat/checkout");
    const tip = remote("rev-parse", ref);
    const prior = remote("rev-parse", ref + "^");
    remote("update-ref", ref, prior, tip);
    await reject("reply");
    remote("update-ref", ref, tip, prior);
    expect(snapshot()).toEqual(receipts);
    const result = await invoke("reply");
    if (!result.ok) throw Error(result.reason);
    const next = read(floor);
    expect(result.value).toMatch(GENERATION);
    expect(result.value).not.toBe(priorFloor.generation);
    const installations: WriterInstallation[] = [
      { source: CLAUDE_CODE_SOURCE, candidate: { ...installed, root: join(home, "claude-package") } },
      { source: LOCAL_CODEX, candidate: installed },
    ];
    expect(JSON.parse(next)).toEqual({ ...priorFloor, generation: result.value, installations });
    const archives = readdirSync(archiveDir);
    expect(archives).toHaveLength(1);
    const archive = read(join(archiveDir, archives[0]!));
    expect(archives[0]).toBe(Bun.CryptoHasher.hash("sha256", archive, "hex") + ".json");
    expect(JSON.parse(archive)).toEqual({ schema: 1, receipts: expect.arrayContaining(receipts) });
    expect(JSON.parse(archive).receipts).toHaveLength(receipts.length);
    for (const name of files) expect(existsSync(join(state, name))).toBeFalse();
    expect((await invoke("reply")).ok).toBeFalse();
    expect(read(floor)).toBe(next);
    expect(refs()).toBe(published);
  });
}
