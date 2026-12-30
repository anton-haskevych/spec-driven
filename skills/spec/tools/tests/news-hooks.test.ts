import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { bookkeeping, change } from "../hub/change";
import { listen } from "../sessions/listen";
import { createTree } from "./tree";
import { hubFolder, valueOf } from "./hub-fixture";

// The real scripts, as a host starts them.
const PROJECT = "github.com/team/shop";
const LINE = "spec-driven news: Nobody holds phase 7 of tags any more. What is in your folder stays there. Take it again before you go on with it.";
let home: ReturnType<typeof hubFolder>;

beforeEach(() => (home = hubFolder()));
afterEach(() => home[Symbol.dispose]());

const run = (script: string, payload: object, folder = home.root) => Bun.spawnSync(["bun", join(import.meta.dir, "..", "hooks", `${script}.ts`)],
  { stdin: Buffer.from(JSON.stringify(payload)), env: { ...process.env, SPEC_HUB: folder } }).stdout.toString();
const saidBy = (output: string) => output && JSON.parse(output).hookSpecificOutput;

// Its claim goes away without its doing.
function losesPhase(session: string) {
  const hub = home.open();
  const claims = (sql: string) => valueOf(change(hub, (db) => (db.run(sql), { ok: true, value: undefined, events: "bookkeeping" })));
  claims(`INSERT INTO claims (project, spec, phase, session, person, machine, cwd, taken_at, remote_sha) VALUES ('${PROJECT}', 'tags', '7', '${session}', 'Anton', 'mac', '/tags', '2026-12-23T10:00:00Z', 'c1')`);
  valueOf(listen(hub, PROJECT, session, { spec: "tags", phase: "7" }));
  claims("DELETE FROM claims");
}

for (const [script, event, session, name] of [
  ["after-step", "PostToolBatch", "s1", "Claude, at its next step"], ["hub-news", "UserPromptSubmit", "s1", "Claude, with its next prompt"], ["hub-news", "SessionStart", "s1", "Claude, reopened"],
  ["codex", "PostToolUse", "codex-s1", "Codex, at its next step"], ["codex", "UserPromptSubmit", "codex-s1", "Codex, with its next prompt"], ["codex", "SessionStart", "codex-s1", "Codex, reopened"],
] as const) test(`${name}: the session is told once, and a helper of it uses nothing up`, () => {
  losesPhase(session);
  const payload = { session_id: "s1", hook_event_name: event, cwd: home.root, transcript_path: "/gone", tool_name: "Bash" };
  expect(run(script, { ...payload, agent_id: "helper" })).toBe("");
  expect(saidBy(run(script, payload))).toEqual({ hookEventName: event, additionalContext: LINE });
  expect(run(script, payload)).toBe("");
});

const NO_NEWS = { "Claude, just started": ["hub-news", { hook_event_name: "SessionStart", source: "startup" }], "Claude, with a prompt": ["hub-news", { hook_event_name: "UserPromptSubmit" }], "Codex, with a prompt": ["codex", { hook_event_name: "UserPromptSubmit" }] } as const;
test.each(Object.entries(NO_NEWS))("%s without a spec: it says nothing, and the project of its folder is looked after", (_, [script, moment]) => {
  using repo = { ...createTree("plain-"), [Symbol.dispose]() { this.cleanup(); } };
  const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo.root }), hub = home.open();
  const looksIn = (cwd: string) => {
    expect(run(script, { ...moment, session_id: "s1", cwd })).toBe("");
    return hub.db.query("SELECT name FROM leases").values().flat();
  };
  expect(looksIn(repo.root), "no project").toEqual([]);
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/team/shop.git");
  expect(looksIn(repo.root), "a project that never used a spec").toEqual([]);
  valueOf(bookkeeping.rememberClone(hub, { commonDir: join(repo.root, ".git"), mainDir: repo.root, origin: "https://github.com/team/shop.git" }));
  expect(looksIn(repo.root)).toEqual([`look ${PROJECT}`]);
});

test("who never used a spec gets nothing, and no hub is made for them", () => {
  const empty = createTree("no-hub-");
  for (const [script, event] of [["hub-news", "UserPromptSubmit"], ["codex", "PostToolUse"]] as const)
    expect(run(script, { session_id: "s1", hook_event_name: event, cwd: empty.root, tool_name: "Bash" }, empty.root)).toBe("");
  expect(readdirSync(empty.root)).toEqual([]);
  empty.cleanup();
});
