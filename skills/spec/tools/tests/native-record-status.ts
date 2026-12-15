import { expect } from "bun:test";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { gitAt, stateDirIn } from "../core/git";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { validateRecordDoc } from "../plan/kinds";
import { fieldPlan } from "../plan/ops/field";
import { RECORD_LAYOUT } from "../record/layout";
import { refreshRecordCopy } from "../record/mirror";
import { outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { trackPush } from "../record/replay";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { legacyClaudeRef } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { createTree } from "./tree";

export function treeState(dir: string) {
  if (!existsSync(dir)) return null;
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).sort().map(name => {
    const file = join(dir, name);
    const stat = lstatSync(file, { bigint: true });
    return [name, stat.ino, stat.ctimeNs, stat.mtimeNs, ...(stat.isFile() ? [readFileSync(file, "utf8")] : [])];
  });
}

export async function nativeRecordStatus(repo: TestRepo, runner: Runner) {
  const tree = createTree("local-record-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    await checkInstalledRestart(repo, home, assets.value, async ({ cwd, bin, sessionId, replies }) => {
      const git = gitAt(cwd, runner);
      const port = gitRecordPort(git);
      const executable = Bun.which("git");
      if (!port || !executable) throw Error("missing isolated origin");
      const blocked = join(home, "blocked");
      writeFileSync(join(bin, "git"), [
        "#!/bin/sh",
        'case "$1:$2" in remote:*|rev-parse:*|symbolic-ref:*|for-each-ref:*|cat-file:*|ls-tree:-r|--no-replace-objects:show|--no-replace-objects:merge-base|config:--name-only) ;;',
        '*) echo "$*" >> "' + blocked + '"; exit 98;; esac',
        'if [ "$GIT_OPTIONAL_LOCKS" != "0" ] || [ "$GIT_NO_LAZY_FETCH" != "1" ] || [ -n "$GIT_ALLOW_PROTOCOL" ]; then',
        '  echo "unexpected Git environment" >> "' + blocked + '"; exit 99; fi',
        'exec "' + executable + '" "$@"',
      ].join("\n"), { mode: 0o755 });
      const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
      const text = { type: "text", text: "record status" };
      const turn = { id: "current", status: "inProgress", items: [{ type: "userMessage", id: "request", content: [skill, text] }] };
      replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns: [turn], threadSource: null,
        ephemeral: false, status: { type: "active", activeFlags: [] } } };
      replies["thread/turns/list"] = { data: [{ id: turn.id, status: turn.status }], nextCursor: null };
      const script = join(root, "skills/spec/tools/runtime/codex/record-status.ts");
      const common = join(cwd, ".git");
      const state = () => [treeState(stateDirIn(common)), repo.git("show-ref"), repo.git("--git-dir", repo.origin, "show-ref")];
      const dir = outboxDir(common);
      async function status(denied = false, command = ["record", "status"]) {
        const before = state();
        const proc = Bun.spawn([process.execPath, script, ...command], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000,
          env: { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
            GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" },
        });
        const [out, error, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        expect(code, out + error).toBe(denied ? 1 : 0);
        expect(existsSync(blocked) ? readFileSync(blocked, "utf8") : "").toBe("");
        expect(state()).toEqual(before);
        const response = parseJson(out);
        if (!isRecord(response) || response.ok !== !denied) throw Error(out);
        if (denied) return {};
        if (!isRecord(response.value)) throw Error(out);
        return response.value;
      }
      text.text = "record sync";
      await status(true);
      text.text = "record status";
      expect(await status()).toMatchObject({ live: false, origin: "configured", tip: null, pending: 0, mirror: null });
      const page = ["page", "summary"];
      text.text = "page summary";
      await status(true);
      await status(true, page);
      text.text = "record status";
      const docs = joinedDocs("alpha", [phaseDoc()], { layout: RECORD_LAYOUT, focus: "must" });
      const first = await writeRecord(port, () => ({ ops: Object.entries(docs).map(([path, doc]) => ({ op: "create", path, doc })) }),
        { validate: validateRecordDoc });
      if (first.kind !== "landed") throw Error(first.kind);
      expect((await refreshRecordCopy(git, common, first.tip)).ok).toBeTrue();
      const actor = { ref: { source: LOCAL_CODEX, id: sessionId }, host: hostname() };
      const args = { spec: "alpha", key: "focus", focus: "move", value: "should", expected: "must" } as const;
      const intent = { actor, session: sessionId, command: "field", args };
      const interrupted = trackPush(port, intent, (attempt, lease) => {
        const pending = { ...intent, attempt };
        queueIntent(dir, pending, new Date());
        return port.push(attempt.commit, lease);
      });
      const second = await writeRecord(interrupted, fieldPlan(args), { validate: validateRecordDoc });
      if (second.kind !== "landed") throw Error(second.kind);
      expect(await status()).toMatchObject({ live: false, origin: "configured", tip: second.tip,
        mirror: { tip: first.tip, ageMs: expect.any(Number) }, pending: 1,
        queue: [{ mine: true, publication: "in-local-tip", next: expect.stringContaining("Do not resend") }] });
      const foreign = { ...intent, actor: { ...actor, ref: legacyClaudeRef(sessionId) }, refused: "another session's private conflict" };
      queueIntent(dir, foreign, new Date());
      const shared = await status();
      expect(shared).toMatchObject({ pending: 2, queue: [
        { mine: true, owner: expect.stringContaining("codex/") }, { mine: false, owner: expect.stringContaining("claude/") },
      ] });
      expect(JSON.stringify(shared)).not.toContain("private conflict");
      await status(true, page);
      text.text = "page summary";
      repo.write("docs/specs/_playbook/settings.md", "---\nboard:\n  record: off\n---\n");
      await status(true, page);
      unlinkSync(join(cwd, "docs/specs/_playbook/settings.md"));
      const summary = await status(false, page);
      expect(summary).toMatchObject({ kind: "page-summary", live: false, tip: second.tip, pending: 2 });
      expect(JSON.stringify(summary)).toContain("alpha · 0/1 phases complete · should");
      expect(JSON.stringify(summary)).not.toContain("private conflict");
      expect(JSON.stringify(summary)).not.toContain(sessionId);
      text.text = "page summary --publish";
      await status(true, page);
      text.text = "page summary";
      await status(true, [...page, "--publish"]);
      repo.git("remote", "remove", "origin");
      await status(true, page);
      text.text = "record status";
      const missing = await status();
      expect(missing).toMatchObject({ origin: "missing", live: false, pending: 2 });
      expect(JSON.stringify(missing)).toContain("No origin configured");
      expect(JSON.stringify(missing)).not.toContain("record sync");
      const hidden = join(home, "private");
      writeFileSync(hidden, "untrusted text");
      const unsafe = join(dir, "3.json");
      symlinkSync(hidden, unsafe);
      expect(await status()).toMatchObject({ queue: null, pending: null });
      unlinkSync(unsafe);
      writeFileSync(unsafe, "{");
      expect(await status()).toMatchObject({ pending: 3, queue: [{ n: 1 }, { n: 2 }, { n: 3, status: "blocked" }] });
    });
  } finally { tree.cleanup(); }
}
