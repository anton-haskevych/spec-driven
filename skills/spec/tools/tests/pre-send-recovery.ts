import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { isRecord } from "../core/frontmatter";
import { RECORD_REF } from "../record/layout";
import type { runManagedInvocation } from "../runtime/codex/managed-invocation";
import { claimPath } from "./claims-managed-fixture";
import { codexPort } from "./cross-host-trial-ports";
import type { TestRepo } from "./git-repo";
import { installed } from "./interrupted-pickup";
import { fixture } from "./managed-entry";
import type { Runner } from "../core/run";

export async function preSendCase(repo: TestRepo, runner: Runner) {
  const { target: { branch } } = fixture(repo, "main");
  const pilot = repo.clone("sender");
  pilot.git("switch", "-q", "--track", "origin/" + branch);
  await installed(pilot, runner, async host => {
    const { home, bin, cwd, replies, codexRoot, sessionId } = host;
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const refs = () => remote("show-ref");
    const actor = codexPort(host, sessionId);
    await actor.orient(false);
    await actor.confirm(false);
    const initial = refs();
    const main = remote("rev-parse", "main");
    const record = remote("rev-parse", RECORD_REF);
    const ref = claimRef("alpha", "1");
    const claim = remote("rev-parse", ref);
    const mirror = readFileSync(join(cwd, claimPath), "utf8");
    const note = "Keep this note for the next session.\n";
    pilot.write("src/alpha.ts", "updated code\n");
    pilot.commitAll("work");
    const work = pilot.git("rev-parse", "HEAD");
    await actor.write(note);
    pilot.commitAll("note");
    const head = pilot.git("rev-parse", "HEAD");
    const state = join(cwd, ".git/spec-board");
    const log = join(home, "sends");
    const sends = () => existsSync(log) ? readFileSync(log, "utf8").trimEnd().split("\n") : [];
    async function invoke(action: "handoff" | "confirm-handoff", stop = false, caller = sessionId) {
      const file = join(codexRoot, "skills/spec/tools/tests/pre-send-recovery-child.ts");
      const proc = Bun.spawn([process.execPath, file, action, stop ? "interrupt" : "normal", log], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 150000, env: {
          HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: caller,
          GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
          GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
          GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, err + out).toBe(0);
      const result: Awaited<ReturnType<typeof runManagedInvocation>> = JSON.parse(out);
      return result;
    }
    const response = replies["thread/read"];
    if (!isRecord(response) || !isRecord(response.thread) || !Array.isArray(response.thread.turns)) throw Error("missing thread");
    const turns = response.thread.turns;
    const yes = "Yes, publish and hand off";
    function reply(question: string, id: string) {
      const prompt = turns.at(-1);
      if (!isRecord(prompt) || !Array.isArray(prompt.items)) throw Error("missing request");
      const final = { id: id + "-question", type: "agentMessage", phase: "final_answer", text: question };
      prompt.items.push(final);
      prompt.status = "completed";
      const answer = { type: "text", text: yes };
      turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: id + "-answer", content: [answer] }] });
      return { answer, final };
    }
    const preview = await invoke("handoff");
    if (!preview.ok || preview.value.kind !== "publication") throw Error("missing first question");
    const first = reply(preview.value.question, "first-confirmation");
    expect(await invoke("confirm-handoff", true)).toMatchObject({ ok: false, status: "reconcile" });
    const name = readdirSync(state).find(file => file.endsWith(".handoff"));
    if (!name) throw Error("expected immutable handoff marker");
    const marker = join(state, name);
    const original = readFileSync(marker, "utf8");
    const intents = join(state, "handoff-intents");
    const unchanged = () => {
      expect(refs()).toBe(initial);
      expect(readFileSync(marker, "utf8")).toBe(original);
      expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(mirror);
      expect(pilot.git("rev-parse", "HEAD")).toBe(head);
      expect(existsSync(join(state, "workspace.lock"))).toBeFalse();
      expect(sends()).toBeEmpty();
    };
    unchanged();
    expect(existsSync(intents)).toBeFalse();
    expect((await invoke("confirm-handoff")).ok).toBeFalse();
    turns.at(-1)!.status = "completed";
    const skill = { type: "skill", name: "spec-driven:spec", path: join(codexRoot, "skills/spec/SKILL.md") };
    turns.push({ id: "new-request", status: "inProgress", items: [{ id: "again", type: "userMessage",
      content: [{ type: "text", text: "handoff alpha 1" }, skill] }] });
    expect((await invoke("handoff", false, "other")).ok).toBeFalse();
    first.answer.text = "No";
    expect((await invoke("handoff")).ok).toBeFalse();
    first.answer.text = yes;
    mkdirSync(intents, { mode: 0o700 });
    writeFileSync(join(intents, "unknown"), "pending");
    expect((await invoke("handoff")).ok).toBeFalse();
    unlinkSync(join(intents, "unknown"));
    const moved = remote("commit-tree", main + "^{tree}", "-p", main, "-m", "unrelated movement");
    remote("update-ref", "refs/heads/main", moved, main);
    expect((await invoke("handoff")).ok).toBeFalse();
    remote("update-ref", "refs/heads/main", main, moved);
    unchanged();
    const retry = await invoke("handoff");
    if (!retry.ok) throw Error(retry.reason);
    if (retry.value.kind !== "publication") throw Error("missing renewed handoff");
    const question = retry.value.question;
    expect(question).not.toBe(preview.value.question);
    for (const part of ["Retry check", JSON.stringify(note), work, head, main, yes]) expect(question).toContain(part);
    unchanged();
    const renewed = reply(preview.value.question, "new-answer");
    expect((await invoke("confirm-handoff")).ok).toBeFalse();
    renewed.final.text = question;
    renewed.answer.text = "Yes";
    expect((await invoke("confirm-handoff")).ok).toBeFalse();
    renewed.answer.text = yes;
    unchanged();
    const closed = await invoke("confirm-handoff");
    if (!closed.ok) throw Error(closed.reason);
    expect(closed.value.kind).toBe("closed");
    expect(remote("rev-parse", branch)).toBe(head);
    expect(remote("show", "main:docs/specs/alpha/in-flight/phase-1.md")).toBe(note.trim());
    expect(remote("for-each-ref", ref)).toBe("");
    expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
    expect(readFileSync(marker, "utf8")).toBe(original);
    expect(sends().filter(row => row.includes("--atomic"))).toHaveLength(1);
    expect(sends().filter(row => row.includes("--force-with-lease=" + ref + ":" + claim))).toHaveLength(1);
    expect(sends().filter(row => row.includes("--force-with-lease=" + RECORD_REF + ":" + record))).toHaveLength(1);
    const after = refs();
    expect((await invoke("confirm-handoff")).ok).toBeFalse();
    expect(refs()).toBe(after);
    expect(sends()).toHaveLength(3);
  });
}
