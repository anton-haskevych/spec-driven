import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { FIELD_COMMAND, type FieldIntent } from "../plan/ops/field";
import { RECORD_LAYOUT, RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { OUTBOX_LOCK, outboxDir, queueIntent, type OutboxEntry } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { legacyClaudeRef } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { treeState } from "./native-record-status";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { cardDoc, questionDoc, sourceDoc } from "./record-factories";
import { createTree } from "./tree";

function pageReader(repo: TestRepo, { cwd, bin, sessionId, replies, home, codexRoot: root }: Parameters<typeof checkHostRestart>[0]) {
  const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
  const text = { type: "text", text: "" };
  const turn = { id: "view", status: "inProgress", items: [{ id: "prompt", type: "userMessage", content: [skill, text] }] };
  replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns: [turn],
    threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
  replies["thread/turns/list"] = { data: [{ id: turn.id, status: turn.status }], nextCursor: null };
  const executable = Bun.which("git");
  if (!executable) throw Error("missing git");
  const blocked = join(home, "blocked");
  const queries = join(home, "queries");
  writeFileSync(queries, "");
  writeFileSync(join(bin, "gh"), '#!/bin/sh\necho gh >> "' + blocked + '"\nexit 99\n', { mode: 0o755 });
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh",
    'case "$1:$2" in remote:*|rev-parse:*|symbolic-ref:*|for-each-ref:*|cat-file:*|ls-tree:*|config:--name-only) ;;',
    'ls-remote:--refs) [ "$*" = "ls-remote --refs --exit-code origin ' + RECORD_REF + '" ] || exit 97',
    '  echo "read" >> "' + queries + '"',
    '  [ "$OFFLINE_FIXTURE" != "yes" ] || exit 1;;',
    '*) echo "$*" >> "' + blocked + '"; exit 98;; esac',
    'exec "' + executable + '" "$@"',
  ].join("\n"), { mode: 0o755 });
  const script = join(root, "skills/spec/tools/runtime/codex/page-request.ts");
  return async function read(args: string[], mode: "online" | "offline" | "mismatch" | "blocked" = "online") {
    const before = treeState(repo.root);
    const calls = readFileSync(queries, "utf8");
    text.text = mode === "mismatch" ? "record sync" : args.join(" ");
    const child = Bun.spawn([process.execPath, script, ...args], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000,
      env: { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
        GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", CODEX_THREAD_ID: sessionId,
        OFFLINE_FIXTURE: mode === "offline" ? "yes" : "no" },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + error).toBe(mode === "blocked" || mode === "mismatch" ? 1 : 0);
    expect(treeState(repo.root)).toEqual(before);
    expect(existsSync(blocked) ? readFileSync(blocked, "utf8") : "").toBe("");
    expect(out).not.toMatch(/private conflict|Queued owner/);
    if (args.includes("--local") || args.includes("summary") || mode === "mismatch" || mode === "blocked")
      expect(readFileSync(queries, "utf8")).toBe(calls);
    return out;
  };
}

async function checkSnapshots(read: ReturnType<typeof pageReader>, tip: string, id: string, quote: string) {
  const live = parseJson(await read(["page", "--json"]));
  const queued = { owner: expect.stringContaining("codex/"), status: "queued" };
  expect(live).toMatchObject({ snapshot: { readOnly: true, record: "published", tip, pending: 3,
    queue: [queued, queued, { owner: expect.stringContaining("claude/"), status: "other" }] },
    page: { specs: [{ spec: "alpha", recordedOwner: "Sam", focus: "must" }],
      cards: [{ id, recordedAssignee: "Jamie", origin: { quote } }] } });
  const html = await read(["page", id]);
  expect(html).toContain("Read &lt;script&gt;");
  expect(html).toContain("Which color?");
  expect(html).toContain("3 local pending entries");
  expect(html).not.toMatch(/<script|<form|<iframe|EventSource|http:|https:/);
  const local = parseJson(await read(["page", id, "--local", "--json"]));
  expect(local).toMatchObject({ snapshot: { record: "cached", cached: true }, card: { id } });
  expect(parseJson(await read(["page", "c99", "--json", "--local"]))).toMatchObject({
    snapshot: { coverage: "skipped", record: "cached" }, card: null, error: "no card c99 on the board",
  });
  const offline = await read(["page"], "offline");
  expect(offline).toContain("Cached board");
  expect(offline).toContain("may be stale");
  expect(offline).toContain("Which color? · Recommendation Green");
  expect(offline).not.toContain("Published board");
}

async function seedPage(repo: TestRepo, runner: Runner) {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing board");
  const title = "Read <script>alert(1)</script>\x1b[2J\u202e" + "x".repeat(500);
  const card = cardDoc({ id: "c1", title, assignee: "Jamie", coveredBy: ["alpha"] });
  const origin = sourceDoc({ card: card.id, quote: "Keep both labels." });
  const initial = await writeRecord(port, () => ({ ops: [
    { op: "update", path: specDocPath("alpha"), patch: { layout: RECORD_LAYOUT, owner: "Sam", focus: "must" } },
    { op: "create", path: cardDocPath(card.id), doc: card },
    { op: "create", path: sourceDocPath(card.id, "a"), doc: origin },
    { op: "create", path: questionDocPath("alpha", "q1"), doc: questionDoc({ about: "alpha#2", question: "Which color?", recommend: "Green" }) },
  ] }), { validate: validateRecordDoc });
  if (initial.kind !== "landed") throw Error(initial.kind);
  expect(port.fetchTip()).toEqual({ kind: "at", sha: initial.tip });
  return { tip: initial.tip, card, origin };
}

function queueFieldChanges(common: string, sessionId: string) {
  const dir = outboxDir(common);
  const own = { ref: { source: LOCAL_CODEX, id: sessionId }, host: hostname() };
  const other = { ref: legacyClaudeRef(sessionId), host: hostname() };
  const owner: FieldIntent = { spec: "alpha", key: "owner", expected: "Sam", value: "Queued owner" };
  const focus: FieldIntent = { spec: "alpha", key: "focus", focus: "move", expected: "must", value: "should" };
  const pending = { command: FIELD_COMMAND, session: sessionId, actor: own, args: owner };
  queueIntent(dir, pending, new Date());
  queueIntent(dir, { ...pending, args: focus }, new Date());
  const refused: Omit<OutboxEntry, "n" | "queuedAt"> = { ...pending, actor: other, refused: "private conflict" };
  queueIntent(dir, refused, new Date());
}

function expectSummary(out: string, tip: string, pending: number | null, queue: string) {
  expect(parseJson(out)).toEqual({ kind: "page-summary", live: false, tip, pending, lines: [
    expect.stringContaining("may be stale"), expect.stringContaining("Local queue changes were not applied"),
    expect.stringContaining(queue),
    "Open questions (1)", 'alpha · q1 · alpha#2 · "Which color?"',
    "Unfinished cards (1)", 'c1 · open · "' + "Read <script>alert(1)</script> ".padEnd(95, "x") + '…"',
    "Joined plans (1)", "alpha · 0/2 phases complete · must",
  ] });
}

export async function nativePageCases(repo: TestRepo, runner: Runner) {
  const { tip, card, origin } = await seedPage(repo, runner);
  const tree = createTree("page-local-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "candidate");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    await checkInstalledRestart(repo, home, assets.value, async fixture => {
      const read = pageReader(repo, fixture);
      const { cwd, sessionId } = fixture;
      const common = join(cwd, ".git");
      const summary = ["page", "summary"];
      await read(["page", "--serve"], "blocked");
      await read(["page", "--json"], "mismatch");
      await read(summary, "mismatch");
      expect(existsSync(stateDirIn(common, "writer-floor.json"))).toBeFalse();
      expectSummary(await read(summary), tip, 0, "Nothing queued locally.");

      queueFieldChanges(common, sessionId);
      const plain = await read(summary);
      expectSummary(plain, tip, 3, "3 pending local changes. Check record status");
      expect(plain).not.toMatch(/Keep both labels|<article|namesake|Published board/);
      await checkSnapshots(read, tip, card.id, origin.quote);

      const moved = repo.git("--git-dir", repo.origin, "commit-tree", tip + "^{tree}", "-p", tip, "-m", "new tip");
      repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, moved, tip);
      const stale = await read(["page"]);
      expect(stale).toContain("Cached board at " + tip);
      expect(stale).toContain("Origin has a different board at " + moved);
      expect(repo.git("status", "--porcelain")).toBe("");
      repo.write("docs/specs/alpha/CLAUDE.md", "unfinished local edits");
      writeFileSync(stateDirIn(common, "workspace.lock"), "another writer");
      expect(await read(summary, "offline")).toBe(plain);
      writeFileSync(join(outboxDir(common), OUTBOX_LOCK), "busy");
      expectSummary(await read(summary), tip, null, "queue unavailable");
      repo.git("update-ref", "-d", RECORD_TRACKING_REF, tip);
      await read(summary, "blocked");
    });
  } finally { tree.cleanup(); }
}
