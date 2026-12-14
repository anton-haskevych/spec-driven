import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inviteFile } from "../runtime/claude/interactive-witness";
import { messages } from "./claude-sdk-fixture";
import { liveSession } from "./factories";
import type { TestRepo } from "./git-repo";
import type { DisposableAdapter, withClaudeLaunch } from "./installed-claude-launch";
import type { launchLab } from "./installed-launch-lab";

type Turn = { id: string; status: string; items: unknown[] };
interface Fixture {
  home: string; bin: string; tool: string; qa: string; sessionId: string;
  lab: ReturnType<typeof launchLab>; command: string[]; project: string;
  original: Turn; turns: Turn[]; target: { path: string }; repo: TestRepo;
}

export async function isolatedClaudeLaunch(fixture: Fixture) {
  const { home, bin, tool, sessionId, qa, lab, command, project, original, turns, target, repo } = fixture;
  const env = { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
    GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com", GIT_COMMITTER_NAME: "spec-tests",
    GIT_COMMITTER_EMAIL: "fixture@example.com", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" };
  const terminal = join(qa, "evidence/disposable-adapter");
  async function sender(stage?: string, tmux = terminal, physical = false) {
    const child = Bun.spawn([process.execPath, join(tool, "tests/installed-claude-launch-child.ts"),
      ...lab.setup, ...(stage ? [stage] : []), ...command], {
      cwd: project, stdout: "pipe", stderr: "pipe", timeout: 90_000,
      env: { ...env, CODEX_THREAD_ID: sessionId, TMUX: tmux, ...(physical && { NO_DISPOSABLE_ADAPTER: "1" }) },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, err).toBe(0);
    const parsed: { result: Awaited<ReturnType<typeof withClaudeLaunch>>; invitations: Parameters<DisposableAdapter>[0][] } = JSON.parse(out);
    if (stage !== "reply") expect(parsed.invitations).toBeEmpty();
    return parsed;
  }
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  expect((await sender()).result.ok).toBeFalse();
  lab.mark();
  expect((await sender(undefined, "existing-server")).result.ok).toBeFalse();
  expect((await sender(undefined, terminal, true)).result.ok).toBeFalse();
  expect((await sender(undefined, "", true)).result.ok).toBeFalse();
  expect(readdirSync(join(qa, "evidence"))).toBeEmpty();
  const preview = (await sender()).result;
  if (!preview.ok || preview.value.kind !== "question") throw Error(JSON.stringify(preview));
  expect(preview.value.finalAnswer).toContain("Confirming delivery grants no permission to claim");
  original.status = "completed";
  original.items.push({ id: "question", type: "agentMessage", phase: "final_answer", text: preview.value.finalAnswer });
  const answer = { type: "text", text: "yes" };
  turns.push({ id: "reply", status: "inProgress", items: [{ id: "answer", type: "userMessage", content: [answer] }] });
  expect((await sender("reply")).invitations).toBeEmpty();
  answer.text = "Yes, launch";
  const sent = await sender("reply");
  expect(sent.result).toMatchObject({ ok: false, status: "pending" });
  expect(sent.invitations).toHaveLength(1);
  const invitation = sent.invitations[0]!;
  const { sessionId: id, cwd, prompt, pluginRoot, title, revision, version } = invitation;
  expect(cwd).toBe(target.path);
  expect(pluginRoot).toBe(join(qa, "peer-git-home/candidate"));
  expect(prompt).toBe("/spec-driven:spec execute alpha 1");
  expect(title).toBe("alpha execute 1");
  expect((await sender("reply")).invitations).toBeEmpty();
  expect((await sender("reconcile")).result.ok).toBeFalse();
  const folder = join(home, ".claude/projects/-trial");
  mkdirSync(folder, { recursive: true });
  const stream = join(folder, id + ".jsonl");
  const pid = process.pid;
  const procStart = "Thu Oct  1 22:53:33 2026";
  const session = liveSession({ pid, cwd, sessionId: id, procStart, status: "busy", name: title });
  writeFileSync(join(home, ".claude/sessions/" + pid + ".json"), JSON.stringify(session));
  writeFileSync(join(bin, "ps"), "#!/bin/sh\nif [ \"$2\" = \"ppid=\" ]; then echo " + pid + "; else echo '" + pid + " " + procStart + "'; fi\n");
  const init = { type: "system", subtype: "init", cwd, session_id: id,
    plugins: [{ name: "spec-driven", version, source: "spec-driven@inline", path: pluginRoot }] };
  const tools = join(pluginRoot, "skills/spec/tools");
  const [PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME] = lab.setup;
  const launch = async (overrides: Record<string, string> = {}) => {
    const child = Bun.spawn([process.execPath, "--preload", join(tools, "tests/installed-claude-launch-receiver.ts"),
      join(tools, "spec.ts"), "context", "-"], { cwd, stdout: "pipe", stderr: "pipe", timeout: 75_000,
      stdin: Buffer.from("execute alpha 1\n"), env: { ...env, PWD: cwd, CLAUDE_CODE_SESSION_ID: id, PROOF_SOURCE: "sdk",
        PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME, PROOF_REVISION: revision, PROOF_ROOT: qa, ...overrides } });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (!out.startsWith("{")) throw Error(code + " " + out.slice(0, 400) + err.slice(0, 400));
    const result: { ok: boolean; kind: string; execution: boolean } = JSON.parse(out);
    expect(code, err + out).toBe(result.ok ? 0 : 1);
    return result;
  };
  function transcript(request: string, extra = false) {
    rmSync(stream, { force: true });
    const recorded = messages(stream, cwd, id);
    recorded.user(request);
    if (extra) recorded.bash("another tool");
    recorded.bash(invitation.command);
  }
  writeFileSync(invitation.init, JSON.stringify(init));
  transcript("execute alpha 1");
  expect((await launch()).ok).toBeFalse();
  transcript(prompt, true);
  expect((await launch()).ok).toBeFalse();
  transcript(prompt);
  expect((await launch({ CLAUDE_CONFIG_DIR: join(home, ".claude") })).ok).toBeFalse();
  expect((await launch({ PROOF_REVISION: "bad" })).ok).toBeFalse();
  writeFileSync(invitation.init, JSON.stringify({ ...init, session_id: crypto.randomUUID() }));
  expect((await launch()).ok).toBeFalse();
  writeFileSync(invitation.init, JSON.stringify(init));
  const receipt = join(qa, "evidence/claude-" + id + ".json");
  const invited = readFileSync(receipt + ".invited", "utf8");
  writeFileSync(receipt + ".invited", "0".repeat(64));
  expect((await launch()).ok).toBeFalse();
  writeFileSync(receipt + ".invited", invited);
  const receiver = launch();
  const deadline = Date.now() + 20_000;
  while (!existsSync(receipt) && Date.now() < deadline) await Bun.sleep(150);
  if (!existsSync(receipt)) throw Error("missing QA receipt " + JSON.stringify(await receiver));
  const saved = readFileSync(receipt, "utf8");
  answer.text = "wait";
  expect((await sender("reconcile")).result.ok).toBeFalse();
  answer.text = "Yes, launch";
  const status = (await sender("reconcile")).result;
  expect(status).toEqual({ ok: true, value: { kind: "receipt-only", execution: false, claimed: false, cwd } });
  expect(await receiver).toEqual({ ok: true, kind: "receipt-only", execution: false });
  expect((await sender("reconcile")).result.ok).toBeFalse();
  expect((await sender("reply")).invitations).toBeEmpty();
  expect(readFileSync(receipt, "utf8")).toBe(saved);
  expect(existsSync(inviteFile(join(project, ".git"), id) + ".witness")).toBeFalse();
  const state = join(project, ".git/spec-board");
  const records = pendingInteractiveLaunches(state);
  if (!records.ok) throw Error(records.reason);
  expect(records.value).toHaveLength(1);
  expect(records.value[0]?.observed).toBeUndefined();
  expect(readdirSync(state).some(name => name.startsWith("entry-"))).toBeFalse();
  expect(refs()).toBe(before);
  expect(repo.git("-C", cwd, "status", "--porcelain")).toBe("");
}
