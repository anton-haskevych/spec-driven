import { expect } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath, prDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { selectedAppleGit } from "./installed-commands";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { prTarget, statusResponse } from "./pr-sync-observation-fixture";
import { prDoc, sessionDoc } from "./record-factories";
import { createTree } from "./tree";

export async function nativePrSync(repo: TestRepo, runner: Runner) {
  const tree = createTree("native-sync-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root, { includeTests: false });
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const { version, revision } = assets.value;
    const spec = "alpha";
    const group = "default";
    const main = repo.git("rev-parse", "HEAD");
    repo.git("switch", "-q", "-c", "feat/alpha");
    repo.write("work", "reviewed work\n");
    repo.commitAll("work");
    const target = prTarget(repo.git("rev-parse", "HEAD"), main);
    const { originKey, branch, head, number } = target;
    repo.git("push", "-q", "origin", branch);
    const remote = (...argv: string[]) => repo.git("--git-dir", repo.origin, ...argv);
    const tip = () => remote("rev-parse", RECORD_REF);
    const raw = (path: string) => remote("show", RECORD_REF + ":" + path);
    const port = gitRecordPort(gitAt(repo.dir, runner));
    if (!port) throw Error("missing local board");
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
      { source: LOCAL_CODEX, candidate: { root, version, revision } },
    ];
    repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
      schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey,
    }));
    await checkInstalledRestart(repo, home, assets.value, async ({ cwd, bin, sessionId, replies }) => {
      const ref = { source: LOCAL_CODEX, id: sessionId };
      const registration = sessionDoc({ ref, spec, branch, mode: "babysit", host: hostname(), tree: basename(cwd),
        who: "spec-tests", planVersion: 1, lastWriteAt: isoTimestamp(new Date()) });
      const path = prDocPath(spec, group);
      const prior = { ...prDoc({ group, branch }), extra: "preserved" };
      const initial = await writeRecord(port, () => ({ ops: [
        { op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT, ship: "hold-for-review" } },
        { op: "create", path, doc: prior },
        { op: "create", path: sessionDocPath(ref), doc: registration },
      ] }), { validate: validateRecordDoc });
      if (initial.kind !== "landed") throw Error(initial.kind);

      const git = selectedAppleGit() ?? Bun.which("git", { PATH: process.env.PATH });
      if (!git) throw Error("missing git");
      // Only the displayed remote is synthetic. All transport still uses the disposable bare origin.
      writeFileSync(join(bin, "git"), "#!/bin/sh\n" +
        'if [ "$1" = remote ] && [ "$2" = get-url ]; then echo ' + target.origin + '; exit 0; fi\n' +
        'exec "' + git + '" "$@"\n', { mode: 0o755 });
      const calls = join(home, "calls");
      const response = join(home, "response");
      const changed = join(home, "changed");
      const program = [
        "#!" + process.execPath,
        'import { appendFileSync, readFileSync } from "node:fs";',
        'const argv = Bun.argv.slice(2);',
        'if (argv.slice(0,5).join(" ") !== "api --hostname github.com graphql -f" || !argv[5]?.startsWith("query=query BoardStatus(")',
        '  || argv[5].includes("mutation") || argv.slice(6).join(" ") !== "-f owner=fixture -f name=example -F number=875") process.exit(91);',
        'const file = ' + JSON.stringify(calls) + ';',
        'appendFileSync(file,"x");',
        'const mode = readFileSync(file,"utf8").length;',
        'console.log(readFileSync(mode >= 3 ? ' + JSON.stringify(changed) + ' : ' + JSON.stringify(response) + ', "utf8"));',
      ].join("\n");
      writeFileSync(join(bin, "gh"), program, { mode: 0o755 });
      const stable = statusResponse(target);
      const altered = statusResponse(target);
      altered.data.repository.pullRequest.reviewDecision = "CHANGES_REQUESTED";
      const command = ["pr", "sync", spec];
      const turns: { id: string; status: string; items: unknown[] }[] = [];
      const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
      function message(text: string, select: boolean) {
        const previous = turns.at(-1);
        if (previous) previous.status = "completed";
        const id = crypto.randomUUID();
        const value = { type: "text", text };
        turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: "user-" + id, content: select ? [skill, value] : [value] }] });
        return value;
      }
      replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns,
        threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });
      const script = join(root, "skills/spec/tools/runtime/codex/pr-sync-request.ts");
      async function invoke(argv: string[], deny = false, first = stable, last = first) {
        writeFileSync(calls, "");
        writeFileSync(response, JSON.stringify(first));
        writeFileSync(changed, JSON.stringify(last));
        const proc = Bun.spawn([process.execPath, script, ...argv], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000,
          env: { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
            GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "tests@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "tests@example.com" },
        });
        const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        expect(code, argv.join(" ") + out + err).toBe(deny ? 1 : 0);
        const result = parseJson(out);
        if (!isRecord(result) || result.ok !== !deny) throw Error(out);
        if (deny) return {};
        if (!isRecord(result.value)) throw Error(out);
        return result.value;
      }
      message(command.join(" "), true);
      await invoke(command, true);
      expect(readFileSync(calls, "utf8")).toBe("");
      const linked = await writeRecord(port, () => ({ ops: [
        { op: "update", path, patch: { number, headRefOid: head, state: "green" } },
      ] }), { validate: validateRecordDoc });
      if (linked.kind !== "landed") throw Error(linked.kind);
      const preserved = [specDocPath(spec), phaseDocPath(spec, "1"), sessionDocPath(ref)].map(raw);
      message("status alpha", true);
      await invoke(command, true);
      message(command.join(" "), true);
      remote("update-ref", "refs/heads/" + branch, main, head);
      await invoke(command, true);
      remote("update-ref", "refs/heads/" + branch, head, main);
      await invoke(command, true, stable, altered);
      expect(readFileSync(calls, "utf8").length).toBeGreaterThanOrEqual(3);
      expect(tip()).toBe(linked.tip);
      message(command.join(" "), true);
      const result = await invoke(command);
      expect(result).toMatchObject({ kind: "landed", sha: tip() });
      expect(result.message).toContain("Review required");
      expect(result.message).toContain("hold stays in place");
      expect(result.message).toContain(head);
      expect(remote("diff", "--name-only", linked.tip, tip())).toBe(path);
      expect(parseJson(raw(path))).toEqual({ ...prior, number, headRefOid: head, state: "open" });
      const sent = tip();
      await invoke(command, true);
      expect(tip()).toBe(sent);
      expect([specDocPath(spec), phaseDocPath(spec, "1"), sessionDocPath(ref)].map(raw)).toEqual(preserved);
      expect(remote("rev-parse", branch)).toBe(head);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(repo.git("status", "--porcelain")).toBe("");
    });
  } finally { tree.cleanup(); }
}
