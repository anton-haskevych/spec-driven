import { expect } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkHostRestart } from "./host-restart-fixture";
import { installedPath } from "./installed-commands";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

type Setup = Parameters<typeof checkHostRestart>[0];
type Turn = { id: string; status: string; items: unknown[] };
const busy = { type: "active", activeFlags: [] };
function thread(id: string, cwd: string) {
  return { ...nativeThread(id, cwd).thread, ephemeral: false, threadSource: null, turns: [] as Turn[], name: "" };
}

function recorded({ replies, sessionId, cwd, codexRoot }: Setup) {
  const caller = thread(sessionId, cwd);
  caller.status = busy;
  const threads = new Map([[sessionId, caller]]);
  const starts: string[] = [];
  const sends: { threadId: string; input: unknown[] }[] = [];
  const skill = { type: "skill", name: "spec-driven:spec", path: join(codexRoot, "skills/spec/SKILL.md") };
  const events = { lose: 0, sent: (_id: string) => {} };
  replies["thread/loaded/list"] = () => ({ data: [...threads.keys()], nextCursor: null });
  replies["thread/read"] = ({ threadId }: { threadId: string }) => ({ thread: threads.get(threadId) });
  replies["thread/turns/list"] = ({ threadId, limit }: { threadId: string; limit: number }) => ({
    data: threads.get(threadId)!.turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
  });
  replies["thread/items/list"] = ({ threadId }: { threadId: string }) => ({
    data: [{ turnId: "first-" + threadId, item: threads.get(threadId)!.turns[0]?.items[0] }], nextCursor: null,
  });
  replies["skills/list"] = ({ cwds }: { cwds: string[] }) => ({ data: [{ cwd: cwds[0], errors: [], skills: [
    { name: skill.name, path: skill.path, pluginId: "spec-driven@spec-driven-marketplace", enabled: true },
  ] }] });
  replies["thread/start"] = ({ cwd }: { cwd: string }) => {
    const fresh = thread("fresh-" + starts.push(cwd), cwd);
    threads.set(fresh.id, fresh);
    return { cwd, thread: fresh };
  };
  replies["thread/name/set"] = ({ threadId, name }: { threadId: string; name: string }) => {
    threads.get(threadId)!.name = name;
    return {};
  };
  replies["turn/start"] = (send: typeof sends[number]) => {
    // Bun’s asymmetric matcher can replace a matched value. Keep the live turn independent.
    sends.push(structuredClone(send));
    const fresh = threads.get(send.threadId)!;
    fresh.status = busy;
    fresh.turns.push({ id: "first-" + send.threadId, status: "inProgress", items: [{ type: "userMessage", id: "input", content: send.input }] });
    events.sent(fresh.id);
    if (events.lose !== sends.length) return { turn: { id: "first-" + send.threadId, status: "inProgress" } };
  };
  return { caller, threads, skill, starts, sends, events };
}

function controller(setup: Setup) {
  const { cwd, sessionId, home, bin, codexRoot } = setup;
  const socket = recorded(setup);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
  const path = installedPath(bin);
  writeFileSync(join(bin, "tmux"), '#!/bin/sh\nprintf "%s\\n" "$@" >> "$HOME/terminal"\n', { mode: 0o755 });
  const script = join(codexRoot, "skills/spec/tools/runtime/codex/interactive-controller.ts");
  async function run(id: string, args: string[], entry = script) {
    const child = Bun.spawn([process.execPath, entry, ...args], {
      cwd: socket.threads.get(id)!.cwd, stdout: "pipe", stderr: "pipe", timeout: 360_000,
      env: { HOME: home, TMPDIR: home, PATH: path, TMUX: "fixture", CODEX_THREAD_ID: id,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com" },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect([0, 1], error + out).toContain(code);
    return JSON.parse(out);
  }
  function input(text: string, menu?: string) {
    const turns = socket.caller.turns;
    const previous = turns.at(-1);
    if (previous) {
      previous.status = "completed";
      if (menu) previous.items.push({ type: "agentMessage", id: "menu-" + turns.length, phase: "final_answer", text: menu });
    }
    const id = "turn-" + turns.length;
    const content = [{ type: "text", text }, ...(menu ? [] : [socket.skill])];
    turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: "request-" + id, content }] });
  }
  const receivers: Promise<unknown>[] = [];
  socket.events.sent = id => { receivers.push(run(id, ["receive"])); };
  return { ...socket, receivers, input, terminal: () => readFileSync(join(home, "terminal"), "utf8"),
    launch: (...args: string[]) => run(sessionId, args),
    progress: (id: string, args: string[]) => run(id, args, join(codexRoot, "skills/spec/tools/runtime/codex/coordination-request.ts")),
    pending: () => pendingInteractiveLaunches(join(cwd, ".git/spec-board")) };
}

function project(repo: TestRepo, shared: boolean) {
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  const specs = shared ? ["alpha"] : ["alpha", "beta"];
  for (const spec of specs) {
    const dir = "docs/specs/" + spec + "/";
    repo.write(dir + "CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write(dir + "reviews/first.md", "Reviewed.\n");
    const rows = shared ? [1, 2] : [1];
    repo.write(dir + "progress.md", rows.map(n => "- [ ] Phase " + n + " — Work 42 (phases/phase-" + n + ".md)\n").join(""));
    for (const n of rows) repo.write(dir + "phases/phase-" + n + ".md",
      "---\nneeds: []\n---\n# Phase " + n + "\n\n## Deliverables\n- [ ] work\n");
  }
  repo.commitAll("ready");
  repo.git("push", "-q", "origin", "main");
  repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + JSON.stringify(join(realpathSync(repo.root), "trees")) + "\n---\n");
  return specs.map(spec => {
    const linked = repo.addWorktree("trees/" + spec, "feat/" + spec);
    linked.git("push", "-q", "origin", "HEAD");
    return { ...linked, dir: realpathSync(linked.dir) };
  });
}

export async function selectedFixture(repo: TestRepo, runner: Runner, check: (fixture: ReturnType<typeof controller>,
  trees: ReturnType<typeof project>) => Promise<void>, shared = false) {
  const tree = createTree("sl-");
  try {
    const trees = project(repo, shared);
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    const origin = claimOriginKey(gitAt(repo.dir, runner));
    if (!assets.ok || !origin.ok || !origin.value) throw Error("missing package or origin");
    const { revision, version } = assets.value;
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
      { source: LOCAL_CODEX, candidate: assets.value },
    ];
    repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
      schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey: origin.value,
    }));
    await checkInstalledRestart(repo, home, assets.value, async setup => {
      const fixture = controller(setup);
      try { await check(fixture, trees); }
      finally { await Promise.all(fixture.receivers); }
    });
  } finally { tree.cleanup(); repo.cleanup(); }
}
