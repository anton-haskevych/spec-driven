import { expect } from "bun:test";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { recoverBoardEnd } from "./installed-board-end-recovery";
import { SPEC } from "./join-fixtures";

interface Setup {
  mode?: "interrupted";
  pilot: WorkingCopy; codex: string; claude: string; sessionId: string; replies: Record<string, unknown>;
  args: string[]; env: Record<string, string>;
}

export async function installedCodexBoard(repo: TestRepo, setup: Setup) {
  const { pilot, codex, claude, sessionId, replies, args, env } = setup;
  const cwd = realpathSync(pilot.dir);
  const observer = repo.clone("observer");
  const remote = (...argv: string[]) => repo.git("--git-dir", repo.origin, ...argv);
  const tip = () => remote("rev-parse", RECORD_REF);
  const initial = tip();
  const banner = remote("rev-parse", "main");
  const head = pilot.git("rev-parse", "HEAD");
  const progress = join(cwd, "docs/specs", SPEC, "progress.md");
  const contents = readFileSync(progress, "utf8");
  expect(contents).not.toContain("On the board since");
  expect(remote("rev-parse", banner + "^")).toBe(head);
  const script = join(codex, "skills/spec/tools/tests/installed-codex-board.ts");
  const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
  const request = { type: "userMessage", id: "request", content: [skill, { type: "text", text: "update " + SPEC }] };
  const turns: { id: string; status: string; items: unknown[] }[] = [{ id: "edit", status: "inProgress", items: [request] }];
  replies["thread/loaded/list"] = { data: [sessionId], nextCursor: null };
  replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns,
    threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
  replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
    data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
  });
  async function invoke(argv: string[], denied = false) {
    const proc = Bun.spawn([process.execPath, script, ...args, ...argv], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: { ...env, CODEX_THREAD_ID: sessionId },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, argv.join(" ") + err + out).toBe(denied ? 1 : 0);
    const result = parseJson(out);
    if (!isRecord(result) || result.ok !== !denied) throw Error(out);
    if (denied) return {};
    if (!isRecord(result.value)) throw Error(out);
    return result.value;
  }
  const reader = crypto.randomUUID();
  async function observe() {
    const before = remote("show-ref");
    const proc = Bun.spawn([process.execPath, join(claude, "skills/spec/tools/spec.ts"), "context", "execute", SPEC, "2"], {
      cwd: observer.dir, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: { ...env, CLAUDE_CODE_SESSION_ID: reader },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, err + out).toBe(0);
    expect(remote("show-ref")).toBe(before);
    expect(observer.git("rev-parse", RECORD_TRACKING_REF)).toBe(tip());
    expect(observer.git("status", "--porcelain")).toBe("");
    return out;
  }
  const edit = ["update", SPEC, "edit", "Approved wording", "New wording"];
  const reply = ["reply", "board"];
  const end = ["end", "board"];
  expect(await observe()).toContain("Board: live · plan v2");
  const proof = join(cwd, ".git/spec-driven-completed-join-" + initial + ".json");
  renameSync(proof, proof + ".missing");
  await invoke(edit, true);
  renameSync(proof + ".missing", proof);
  const preview = await invoke(edit);
  if (typeof preview.finalAnswer !== "string") throw Error("missing edit question");
  const text = preview.finalAnswer;
  expect(text).toContain(banner);
  expect(text).toContain("end only this Codex board registration");
  expect(text).toContain("New wording");
  expect(text).toContain("plan v2 to v3");
  const first = turns[0]!;
  first.status = "completed";
  first.items.push({ type: "agentMessage", phase: "final_answer", id: "question", text });
  const answer = { type: "text", text: "Yes" };
  turns.push({ id: "approve", status: "inProgress", items: [{ type: "userMessage", id: "reply", content: [answer] }] });
  await invoke(reply, true);
  answer.text = "Yes, update this plan";
  writeFileSync(progress, contents + "unfinished\n");
  await invoke(reply, true);
  writeFileSync(progress, contents);
  const local = pilot.git("commit-tree", head + "^{tree}", "-p", head, "-m", "changed checkout");
  pilot.git("update-ref", "HEAD", local, head);
  await invoke(reply, true);
  pilot.git("update-ref", "HEAD", head, local);
  const different = remote("commit-tree", initial + "^{tree}", "-p", initial, "-m", "changed board");
  remote("update-ref", RECORD_REF, different, initial);
  await invoke(reply, true);
  expect(tip()).toBe(different);
  remote("update-ref", RECORD_REF, initial, different);
  const moved = remote("commit-tree", banner + "^{tree}", "-p", banner, "-m", "changed main");
  remote("update-ref", "refs/heads/main", moved, banner);
  await invoke(reply, true);
  remote("update-ref", "refs/heads/main", banner, moved);
  expect(tip()).toBe(initial);
  const published = await invoke(reply);
  const live = tip();
  expect(published).toMatchObject({ kind: "landed", sha: live, pendingEnd: true });
  expect(remote("rev-parse", live + "^")).toBe(initial);
  const path = sessionDocPath({ source: LOCAL_CODEX, id: sessionId });
  expect(remote("ls-tree", live, "--", path)).toContain(path);
  await invoke(reply, true);
  const read = await observe();
  expect(read).toContain("Board: live · plan v3");
  expect(read).toContain("2.1 New wording");
  const actor = "codex/" + LOCAL_CODEX.key + " · session " + sessionId.slice(0, 8);
  const author = "Last plan change: v3 by spec-tests on " + hostname() + " · " + actor;
  expect(read.split("\n").filter(line => line.startsWith("Last plan change: "))).toEqual([author]);
  expect(read.split("\n").filter(line => line.startsWith("Session: "))).toEqual([expect.stringContaining(actor)]);
  const advanced = remote("commit-tree", live + "^{tree}", "-p", live, "-m", "new board tip");
  remote("update-ref", RECORD_REF, advanced, live);
  await invoke(end, true);
  expect(tip()).toBe(advanced);
  remote("update-ref", RECORD_REF, live, advanced);
  const closed = setup.mode === "interrupted" ? await recoverBoardEnd({ pilot, remote, invoke, turns, skill, answer }) : await invoke(end);
  expect(closed).toMatchObject({ kind: "ended", sha: tip() });
  expect(remote("diff", "--name-status", live, tip())).toBe("D\t" + path);
  expect(observer.git("rev-parse", RECORD_TRACKING_REF)).toBe(live);
  const afterEnd = (await observe()).split("\n");
  expect(afterEnd).toContain("Board: live · plan v3");
  expect(afterEnd.filter(line => line.startsWith("- [ ]"))).toEqual(["- [ ] 2.1 New wording", "- [ ] 2.2 Beta"]);
  expect(afterEnd.join("\n")).not.toContain("2.1 Approved wording");
  expect(afterEnd.filter(line => line.startsWith("Session: "))).toBeEmpty();
  expect(afterEnd.filter(line => line.startsWith("Last plan change: "))).toEqual([author]);
  await invoke(end, true);
  expect(closed.sha).toBe(tip());
  expect(remote("rev-parse", "main")).toBe(banner);
  expect(pilot.git("rev-parse", "HEAD")).toBe(head);
  expect(readFileSync(progress, "utf8")).toBe(contents);
  expect(pilot.git("status", "--porcelain")).toBe("");
}
