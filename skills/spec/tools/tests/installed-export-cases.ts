import { expect } from "bun:test";
import { mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recordCommand, systemRecordDeps } from "../commands/record";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { hasBoardBanner } from "../plan/banner";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { SPEC } from "./join-fixtures";

export function installedExport(repo: TestRepo, runner: Runner, unjoin?: "complete" | "stamp" | "banner") {
  return withBoardPilot(repo, runner, async ({ pilot, cwd, bin, sessionId, replies, args, codex, env }) => {
    const remote = (...argv: string[]) => repo.git("--git-dir", repo.origin, ...argv);
    const tip = () => remote("rev-parse", RECORD_REF);
    const head = pilot.git("rev-parse", "HEAD");
    const directory = "docs/specs/" + SPEC;
    const progress = directory + "/progress.md";
    const phase = directory + "/phases/phase-2.md";
    const read = (path: string) => readFileSync(join(cwd, path), "utf8");
    const original = read(phase);
    const stub = read(progress);
    const command = ["record", "export", SPEC];
    const reply = ["reply", "export"];
    const script = join(codex, "skills/spec/tools/tests/installed-codex-export.ts");
    const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
    const turns: { id: string; status: string; items: unknown[] }[] = [];
    function message(text: string, select: boolean) {
      const previous = turns.at(-1);
      if (previous) previous.status = "completed";
      const id = crypto.randomUUID();
      const value = { type: "text", text };
      turns.push({ id, status: "inProgress", items: [{ id: "in-" + id, type: "userMessage", content: select ? [skill, value] : [value] }] });
      return value;
    }
    replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns,
      threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
    replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
      data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
    });
    async function invoke(argv: string[], denied = false, publishing = false) {
      const refs = remote("show-ref");
      const proc = Bun.spawn([process.execPath, script, ...args, ...argv], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: { ...env, CODEX_THREAD_ID: sessionId },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, argv.join(" ") + err + out).toBe(denied ? 1 : 0);
      if (!publishing) expect(remote("show-ref")).toBe(refs);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return result;
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    async function preview() {
      message(command.join(" "), true);
      const draft = await invoke(command);
      if (typeof draft.finalAnswer !== "string") throw Error("expected export preview");
      const question = { id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer", text: draft.finalAnswer };
      expect(question.text).toContain(phase);
      expect(question.text).toContain(progress);
      expect(question.text).toContain(tip());
      expect(question.text).toContain(head);
      expect(question.text).toContain("The spec stays joined.");
      turns.at(-1)!.items.push(question);
      return { question, answer: message("Yes, export this snapshot", false) };
    }
    if (unjoin) {
      const ask = [...command, "--unjoin"];
      const confirm = ["reply", "unjoin"];
      message(ask.join(" "), true);
      expect((await invoke(ask, true)).reason).toContain("Publish the complete snapshot");
      const exported = await recordCommand(repo.dir, ["export", SPEC], { ...systemRecordDeps(), runner, env: {} });
      expect(exported).toContain("still on the board");
      repo.commitAll("publish snapshot");
      repo.git("push", "-q", "origin", "main");
      pilot.git("pull", "--ff-only", "origin", "main");
      const published = pilot.git("rev-parse", "HEAD");
      const before = read(progress);
      const executable = Bun.which("git");
      if (!executable) throw Error("missing git");
      const wrapper = join(bin, "git");
      if (unjoin === "complete") {
        message(ask.join(" "), true);
        const first = await invoke(ask);
        turns.at(-1)!.items.push({ id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer", text: first.finalAnswer });
        message("Yes, unjoin " + SPEC, false);
        const port = gitRecordPort(gitAt(repo.dir, runner));
        if (!port) throw Error("missing record");
        const change = (focus: string | null) => writeRecord(port, () => ({
          ops: [{ op: "update", path: specDocPath(SPEC), patch: { focus } }],
        }), { validate: validateRecordDoc });
        expect((await change("must")).kind).toBe("landed");
        await invoke(confirm, true);
        expect(remote("show", RECORD_REF + ":" + specDocPath(SPEC))).toContain("must");
        message(ask.join(" "), true);
        await invoke(ask, true);
        expect((await change(null)).kind).toBe("landed");
        await invoke(confirm, true);
        expect(read(progress)).toBe(before);
      }
      const prior = tip();
      message(ask.join(" "), true);
      const draft = await invoke(ask);
      if (typeof draft.finalAnswer !== "string") throw Error("missing unjoin preview");
      const question = { id: crypto.randomUUID(), type: "agentMessage", phase: "final_answer", text: draft.finalAnswer };
      expect(question.text).toContain("Unjoin " + SPEC + " for every checkout");
      expect(question.text).toContain("specs/" + SPEC + "/spec.json");
      expect(question.text).toContain("temporary session stamp");
      expect(question.text).toContain(prior);
      expect(question.text).toContain(published);
      turns.at(-1)!.items.push(question);
      const answer = message("Yes, export this snapshot", false);
      await invoke(confirm, true);
      answer.text = "Yes, unjoin " + SPEC;
      if (unjoin === "complete") {
        await invoke(reply, true);
        const full = question.text;
        question.text = full.replace("for every checkout", "for my checkout");
        await invoke(confirm, true);
        question.text = full;
        pilot.write(progress, before + "local work\n");
        await invoke(confirm, true);
        expect(read(progress)).toBe(before + "local work\n");
        pilot.write(progress, before);
        writeFileSync(wrapper, '#!/bin/sh\ncase "$1" in ls-remote|fetch) exit 1;; esac\nexec "' + executable + '" "$@"\n', { mode: 0o755 });
        try { await invoke(confirm, true); } finally { unlinkSync(wrapper); }
        const claim = "refs/spec-claims/" + SPEC + "/1";
        remote("update-ref", claim, prior);
        try { await invoke(confirm, true); } finally { remote("update-ref", "-d", claim, prior); }
        expect(read(progress)).toBe(before);
        expect(tip()).toBe(prior);
      }
      if (unjoin !== "complete") writeFileSync(wrapper, [
        "#!/bin/sh",
        'if [ "$1" = push ]; then',
        '  if [ -e .git/already-sent ]; then',
        unjoin === "stamp" ? "    exit 1" : '    echo "other edit" >> ' + progress,
        "  fi",
        "  touch .git/already-sent",
        "fi",
        'exec "' + executable + '" "$@"',
      ].join("\n"), { mode: 0o755 });
      const done = await invoke(confirm, false, true);
      if (unjoin !== "complete") unlinkSync(wrapper);
      expect(done).toMatchObject({ kind: "unjoined", sha: tip(), cleanup: unjoin === "complete" ? "complete" : "pending" });
      expect(remote("rev-parse", "main")).toBe(published);
      expect(remote("ls-tree", RECORD_REF, "--", "specs/" + SPEC)).toBe("");
      expect(remote("rev-parse", RECORD_REF + ":cards")).toBe(remote("rev-parse", prior + ":cards"));
      expect(!!remote("ls-tree", RECORD_REF, "--", "sessions")).toBe(unjoin === "stamp");
      if (unjoin === "complete") {
        expect(hasBoardBanner(read(progress))).toBeFalse();
        expect(pilot.git("diff", "--name-only")).toBe(progress);
      } else {
        expect(done.line).toContain("Do not repeat unjoin");
        expect(read(progress)).toBe(before + (unjoin === "banner" ? "other edit\n" : ""));
      }
      await invoke(confirm, true);
      return;
    }
    const unrelated = "src/keep";
    pilot.write(unrelated, "staged\n");
    pilot.git("add", "--", unrelated);
    pilot.write(unrelated, "unstaged\n");
    const index = pilot.git("ls-files", "--stage");
    message(command.join(" "), true);
    await invoke([...command, "--unjoin"], true);
    pilot.write(phase, original + "local draft\n");
    expect((await invoke(command, true)).reason).toContain("HEAD and the index");
    expect(read(phase)).toEndWith("local draft\n");
    pilot.git("add", "--", phase);
    pilot.write(phase, original);
    expect((await invoke(command, true)).reason).toContain("HEAD and the index");
    expect(pilot.git("show", ":" + phase)).toEndWith("local draft");
    const staged = pilot.git("rev-parse", ":" + phase);
    pilot.git("restore", "--staged", "--", phase);
    const first = await preview();
    expect(first.question.text).toContain("Alpha");
    const port = gitRecordPort(gitAt(repo.dir, runner));
    if (!port) throw Error("no local board");
    const changed = await writeRecord(port, PLAN_INTENTS.task.plan({ spec: SPEC, phase: "2", action: "edit", task: "2.1",
      text: "Current published task" }), { validate: validateRecordDoc });
    if (changed.kind !== "landed") throw Error(changed.kind);
    await invoke(reply, true);
    expect(read(phase)).toBe(original);
    const { question, answer } = await preview();
    expect(question.text).toContain("Current published task");
    answer.text = "Yes";
    await invoke(reply, true);
    answer.text = "Yes, export this snapshot";
    const full = question.text;
    question.text = full.replace("Current published task", "altered preview");
    await invoke(reply, true);
    question.text = full;
    pilot.git("switch", "-q", "-c", "other");
    await invoke(reply, true);
    pilot.git("switch", "-q", "main");
    pilot.write(phase, original + "pending edit\n");
    await invoke(reply, true);
    expect(read(phase)).toEndWith("pending edit\n");
    pilot.write(phase, original);
    const path = join(cwd, phase);
    renameSync(path, path + ".backup");
    symlinkSync(path + ".backup", path);
    await invoke(reply, true);
    unlinkSync(path);
    renameSync(path + ".backup", path);
    const dir = outboxDir(join(cwd, ".git"));
    mkdirSync(dir, { recursive: true });
    const pending = join(dir, "unfinished");
    writeFileSync(pending, "keep");
    await invoke(reply, true);
    expect(readFileSync(pending, "utf8")).toBe("keep");
    unlinkSync(pending);
    const git = Bun.which("git");
    if (!git) throw Error("missing git");
    const wrapper = join(bin, "git");
    writeFileSync(wrapper, '#!/bin/sh\ncase "$1" in ls-remote|fetch) exit 1;; esac\nexec "' + git + '" "$@"\n', { mode: 0o755 });
    try { await invoke(reply, true); } finally { unlinkSync(wrapper); }
    expect(read(phase)).toBe(original);
    expect(read(progress)).toBe(stub);
    writeFileSync(wrapper, [
      "#!/bin/sh",
      'if [ "$*" = "rev-parse --path-format=absolute --git-path index.lock" ] && [ -e .git/spec-board/workspace.lock ]; then',
      '  "' + git + '" update-index --cacheinfo "100644,' + staged + ',' + phase + '" || exit 99',
      "fi",
      'exec "' + git + '" "$@"',
    ].join("\n"), { mode: 0o755 });
    try { await invoke(reply, true); } finally { unlinkSync(wrapper); }
    expect(pilot.git("rev-parse", ":" + phase)).toBe(staged);
    expect(read(phase)).toBe(original);
    expect(read(progress)).toBe(stub);
    pilot.git("restore", "--staged", "--", phase);
    await invoke(reply, true);
    await preview();
    expect(await invoke(reply)).toMatchObject({ kind: "exported", sha: changed.tip });
    expect(read(phase)).toContain("- [ ] Current published task");
    expect(read(phase)).toContain("- [ ] Beta");
    expect(hasBoardBanner(read(progress))).toBeTrue();
    const after = read(phase);
    await invoke(reply, true);
    expect(read(phase)).toBe(after);
    expect(pilot.git("rev-parse", "HEAD")).toBe(head);
    expect(pilot.git("ls-files", "--stage")).toBe(index);
    expect(read(unrelated)).toBe("unstaged\n");
    expect(pilot.git("show", ":" + unrelated)).toBe("staged");
    expect(tip()).toBe(changed.tip);
  });
}
