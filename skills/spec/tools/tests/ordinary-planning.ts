import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { LOCAL_CODEX } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { installedPath } from "./installed-commands";
import { own } from "./planning-fixture";
import { livePackage, serve } from "./planning-package";
import { withSettings } from "./tree";

const spec = "competition-directory-enrichment";
const dir = "docs/specs/" + spec;
const guide = (status: string) => `---
created: 2026-12-14T09:00:00Z
updated: 2026-12-14T10:00:00Z
status: ${status}
---
# Directory
`;

async function checkUnknownOwner(repo: TestRepo, draft: string, phase: string,
  apply: () => Promise<{ code: number; out: string }>) {
  const name = spec + "#1.json";
  const claim = join(repo.dir, ".git/spec-board/claims", name);
  mkdirSync(join(repo.dir, ".git/spec-board/claims"), { recursive: true });
  writeFileSync(claim, JSON.stringify({ schemaVersion: 1, spec, phase: "1", ref: null }), { flag: "wx" });
  const state = () => ({
    files: [claim, draft, ...["CLAUDE.md", "product-brief.md", phase].map(file => join(repo.dir, dir, file))]
      .map(file => readFileSync(file)),
    index: repo.git("ls-files", "--stage"),
    origin: repo.git("--git-dir", repo.origin, "show-ref"),
  });
  const before = state();
  const refused = await apply();
  expect(refused.code, refused.out).toBe(1);
  expect(refused.out).toContain(name);
  expect(state()).toEqual(before);
  expect(existsSync(join(repo.dir, dir, "progress.md"))).toBeFalse();
  unlinkSync(claim);
}

export async function ordinaryPlanningChecks(repo: TestRepo, reader: WorkingCopy, fresh: boolean) {
  const { cwd, root, socketPath, home, revision, runScript, catalog } = livePackage(repo, repo);
  const path = installedPath(home);
  const reviewer = "01ab1234-1234-7123-a123-123456789aaa";
  const reviewDir = realpathSync(reader.dir);
  const offline = "01ab1234-1234-7123-a123-123456789ccc";
  const launched = "01ab1234-1234-7123-a123-123456789bbb";
  let name: unknown = null;
  const deliveries: unknown[] = [];
  const turn = { id: "review-turn", status: "inProgress" };
  const native = serve(socketPath, join(home, ".codex"), (method, params) => {
    const thread = { ...nativeThread(launched, cwd).thread, name, turns: deliveries.length ? [turn] : [],
      status: deliveries.length ? { type: "active", activeFlags: [] } : { type: "idle" } };
    if (method === "thread/start") return { cwd: params.cwd, thread };
    if (params.threadId === launched) {
      if (method === "thread/read") return { thread };
      if (method === "thread/name/set") { name = params.name; return {}; }
      if (method === "turn/start") { deliveries.push(params.input); return {}; } // Lost acknowledgement
      if (method === "thread/turns/list") return { data: thread.turns, nextCursor: null };
      if (method === "thread/items/list") return { data: [{ turnId: turn.id,
        item: { id: "brief", type: "userMessage", content: deliveries[0] } }], nextCursor: null };
    }
    if (method === "thread/loaded/list") return { data: [own, reviewer], nextCursor: null };
    if (method === "thread/read" && params.threadId === offline)
      return { thread: { ...nativeThread(offline, cwd).thread, source: "exec", status: { type: "notLoaded" } } };
    if (method === "thread/read" && params.threadId === reviewer)
      return { thread: { ...nativeThread(reviewer, reviewDir).thread, status: { type: "active", activeFlags: [] } } };
    if (method === "thread/read" && params.threadId === own)
      return { thread: { ...nativeThread(own, cwd).thread, status: { type: "active", activeFlags: [] } } };
  });
  const cli = join(root, "skills/spec/tools/codex.ts");
  const invoke = (request: string, alias: string, args: string[], env = {}) =>
    runScript(cli, ["--skill", join(root, "skills/spec" + alias + "/SKILL.md"), "--request", request,
      "--revision", revision, ...(args.length ? ["--", ...args] : [])], {}, { PATH: path, GIT_ALLOW_PROTOCOL: "file", ...env });
  const mode = (name: string, text = spec) => async (...args: string[]) => {
    const result = await (fresh ? invoke(name + " " + text, "", args) : invoke(text, "-" + name, args));
    expect(result.code, result.error + result.out).toBe(0);
    return result.out;
  };
  const quote = fresh ? "Show the competition venue" : "Keep the organizer's original URL";
  const prep = mode("prep"), create = mode("create"), idea = mode("idea", quote);
  const send = async (stage: typeof prep) => {
    repo.git("add", "--", dir);
    repo.git("commit", "-m", "Save planning docs", "--", dir);
    expect(await stage("publish-docs", spec)).toContain("the push published the docs");
    expect(repo.git("diff", "--cached", "--name-only")).toBe("unrelated.txt");
  };
  try {
    if (!fresh) {
      withSettings(repo);
      repo.commitAll("Existing board");
      repo.git("push", "origin", "main");
      expect(await idea()).toContain("board record on");
      expect(await idea("card", "add", "Directory", "--quote", quote, "--app", "codex", "--commitment", "idea")).toContain("c1 added");
    }
    expect(await prep()).toContain("docs on main");
    if (fresh) {
      expect(await prep("graph", "files", "src/directory.ts")).toContain("No spec");
      expect(await prep("list", "directory")).not.toContain("usage:");
      expect(await prep("sync-main")).toContain("Synced:");
    }
    expect(await prep("session", "register", "prep", spec)).toContain("registered");
    repo.write("unrelated.txt", "Keep me staged");
    repo.git("add", "unrelated.txt");
    repo.write(dir + "/CLAUDE.md", guide("prep"));
    if (fresh) {
      const add = ["card", "add", "Directory", "--quote", quote, "--app", "codex", "--cover", spec];
      expect(await prep(...add)).toContain("c1 added");
      expect(await prep(...add)).toContain("already has card c1");
      repo.write(dir + "/product-brief.md", "First pass");
      await send(prep);
    } else {
      expect(await prep("card", "cover", "c1", spec)).toContain("covered by " + spec);
      expect(await prep("card", "update", "c1", "--commitment", "asked")).toContain("updated");
    }
    repo.write(dir + "/product-brief.md", quote);
    repo.write(dir + "/research/wave-1.md", "Confirmed source");
    await send(prep);
    expect(await create()).toContain("product-brief.md");
    expect(await create("session", "register", "create", spec)).toContain("registered");
    repo.write(dir + "/CLAUDE.md", guide("draft"));
    const phase = "phases/phase-1-data.md";
    repo.write(dir + "/" + phase, "# Collect the data\n");
    const draft = join(home, "draft.json");
    writeFileSync(draft, JSON.stringify({ phases: [{ id: "1", title: "Collect", file: phase, needs: [], tasks: [quote] }] }));
    const apply = ["plan", "apply", spec, "--file", draft];
    if (fresh) {
      const peer = repo.clone("peer");
      peer.write(dir + "/product-brief.md", "Concurrent edit");
      peer.git("commit", "-am", "Correct the brief");
      peer.git("push", "origin", "main");
      const tip = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
      const before = tip();
      expect(await create(...apply)).toContain("concurrent edits");
      expect(existsSync(join(cwd, dir, "progress.md"))).toBeFalse();
      expect(tip()).toBe(before);
      peer.write(dir + "/product-brief.md", quote);
      peer.git("commit", "-am", "Restore agreed brief");
      peer.git("push", "origin", "main");
      const git = Bun.which("git", { PATH: path })!;
      writeFileSync(join(home, "git"), `#!/bin/sh
if [ "$1" = push ] && [ "$2" = --porcelain ]; then
  "${git}" "$@" >/dev/null || exit 1
  echo lost >"${home}/dropped"
  exit 1
fi
exec "${git}" "$@"
`, { mode: 0o755 });
    }
    if (!fresh) await checkUnknownOwner(repo, draft, phase, () => invoke(spec, "-create", apply));
    expect(await create(...apply)).toContain("progress.md written");
    if (fresh) {
      unlinkSync(join(home, "git"));
      expect(existsSync(join(home, "dropped"))).toBeTrue();
      expect(await create(...apply)).toContain("already has progress.md");
      expect(await create("settings")).toContain("board record on");
    }
    const validate = () => create("doctor", spec, "--file", "CLAUDE.md");
    expect(await validate()).toContain("clean (1 file)");
    if (!fresh) {
      repo.write(dir + "/CLAUDE.md", guide("draft").replace("status:", "owner: Sam\nstatus:"));
      const issue = await validate();
      expect(issue).toContain("owner");
      expect(issue).not.toContain("status");
      repo.write(dir + "/CLAUDE.md", guide("done"));
      expect(await validate()).toContain("status");
      repo.write(dir + "/CLAUDE.md", guide("draft"));
    }
    await send(create);
    reader.git("fetch", "origin", "main:refs/remotes/origin/main", RECORD_REF + ":" + RECORD_TRACKING_REF);
    const record = (file: string) => JSON.parse(reader.git("show", RECORD_TRACKING_REF + ":" + file));
    expect(record(sessionDocPath({ source: LOCAL_CODEX, id: own }))).toMatchObject({ mode: "create", spec });
    expect(record("cards/0/c1.json")).toMatchObject({ coveredBy: [spec], commitment: "asked" });
    expect(record("sources/c1/a.json")).toMatchObject({ app: "codex", quote });
    expect(reader.git("ls-tree", "-r", "--name-only", RECORD_TRACKING_REF, "cards/")).toBe("cards/0/c1.json");
    const commits = reader.git("log", "--format=%s", RECORD_TRACKING_REF).split("\n");
    expect(commits.filter(x => x === "record: plan " + spec)).toHaveLength(1);
    expect(reader.git("show", "origin/main:" + dir + "/product-brief.md")).toBe(quote);
    expect(reader.git("show", "origin/main:" + dir + "/CLAUDE.md")).toContain("status: draft");
    expect(reader.git("show", "origin/main:" + dir + "/progress.md")).toContain("On the board");
    expect(record("specs/" + spec + "/phases/1.json")).toMatchObject({ tasks: [{ text: quote }] });
    expect(reader.git("ls-tree", "origin/main", "unrelated.txt")).toBe("");
    if (!fresh) return;
    mkdirSync(join(home, ".claude/sessions"), { recursive: true });
    const published = await runScript(cli, ["--observe", "--revision", revision,
      "--skill", join(root, "skills/spec-status/SKILL.md"), "--", spec, "--published"], {},
      { PATH: path, GIT_ALLOW_PROTOCOL: "file" });
    expect(published.code, published.error + published.out).toBe(0);
    expect(published.out).toContain("1 — Collect");
    expect(await create("close-check", spec)).toContain("close");
    expect(await create("ready", spec)).toContain("Collect");
    for (const tail of [["crew", "start"], ["plan", "apply", "other", "--file", draft], ["session", "register", "prep", "other"]])
      expect((await invoke(spec, "-prep", tail)).code).toBe(1);
    expect((await invoke(spec, "-create", [])).code).toBe(1);
    expect((await invoke(spec, "-prep", [])).code).toBe(1);
    expect((await invoke(spec, "-prep", ["push"])).code).toBe(1);
    expect((await invoke("other", "-prep", ["card", "update", "c1", "--priority", "p1"])).out).toContain("Card does not cover");
    expect(await create("session", "end")).toContain("ended");
    const focus = 'Keep "A2".\nDo we need all three steps?';
    const launch = ["launch", "review", spec, "--prompt", focus, "--prompt", "Check contrast.", "--context", "See design.md"];
    expect((await invoke(spec, "-review", ["launch", "review", "other"])).code).toBe(1);
    const refused = await invoke(spec, "-review", ["sync-main"], { CODEX_THREAD_ID: offline });
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("launch review " + spec);
    expect((await invoke(spec, "-review", launch, { CODEX_THREAD_ID: offline })).code).toBe(1);
    expect(deliveries).toHaveLength(0);
    const sent = await invoke(spec, "-review", launch);
    expect(sent.code, sent.out + sent.error).toBe(0);
    expect(sent.out).toContain(launched);
    expect(sent.out).toContain(turn.id);
    expect((await invoke("review " + spec, "", launch)).out).toContain(launched);
    expect((await invoke(spec, "-review", [...launch, "--after", launched])).code).toBe(1);
    expect(deliveries).toEqual([[{ type: "text", text: expect.stringContaining(focus) },
      { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") }]]);
    const brief = JSON.stringify(deliveries);
    for (const detail of [revision, "review " + spec, "Check contrast.", "See design.md", cwd]) expect(brief).toContain(detail);
    const review = async (...args: string[]) => {
      const result = await runScript(cli, ["--skill", join(root, "skills/spec-review/SKILL.md"), "--request", spec,
        ...(args.length ? ["--", ...args] : [])], {}, { CODEX_THREAD_ID: reviewer, PATH: path, GIT_ALLOW_PROTOCOL: "file" }, reviewDir);
      expect(result.code, result.error + result.out).toBe(0);
      return result.out;
    };
    reader.write(".codex/agents/principal-engineer.toml", 'developer_instructions = "Check the venue source."');
    expect(await review()).toContain("sync-main");
    expect(await review("sync-main")).toContain("Synced:");
    const context = await review("context", "review", spec);
    expect(context).toContain(".codex/agents/principal-engineer.toml");
    expect(context).toContain("1.1 " + quote);
    const change = (...args: string[]) => review("phase", "task", spec, "1", "--edit", "1.1", ...args);
    const revised = "Show the published venue";
    expect(await change(revised, "--if-text", quote)).toContain("reworded");
    const tip = () => reader.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
    const accepted = tip();
    expect(await change(revised, "--if-text", quote)).toContain("already reads");
    expect(await change("Show the city", "--if-text", quote)).toContain("changed");
    expect(tip()).toBe(accepted);
    expect(await review("context", "review", spec)).toContain("1.1 " + revised);
    expect(repo.git("diff", "--cached", "--name-only")).toBe("unrelated.txt");
    expect((await invoke(spec, "-prep", [], { CODEX_THREAD_ID: "other" })).code).toBe(1);
    repo.write("docs/specs/other/CLAUDE.md", "# Different target");
    const other = mode("prep", "other");
    expect(await other("card", "add", "Directory", "--quote", quote, "--app", "codex", "--cover", "other")).toContain("c2 added");
    repo.write(".git/spec-board/writer-floor.json", "{}");
    expect((await invoke("new-plan", "-prep", [])).out).toContain("writer protection");
  } finally {
    native.stop();
    catalog.stop();
  }
}
