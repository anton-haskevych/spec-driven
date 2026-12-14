import { checkQuestion } from "./pickup-question";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { ClaudeManagedRequest, runClaudeManagedRequest } from "../runtime/claude/managed-request";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { claimFile } from "../claims/store";
import { claimPath } from "./claims-managed-fixture";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import type { FixtureGrant } from "./claude-managed-request-child";
import { codexPort } from "./cross-host-trial-ports";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { checkHostRestart } from "./host-restart-fixture";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { traceJoinedPushes } from "./installed-joined-recovery";
import { fixture } from "./managed-entry";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { joinedFixture } from "./shared-handoff";
import { createTree } from "./tree";

type Host = Parameters<typeof codexPort>[0];
type Reply = Awaited<ReturnType<typeof runClaudeManagedRequest>>;
const notePath = "docs/specs/alpha/in-flight/phase-1.md";

function claude(host: Host, copy: WorkingCopy, session: string, generation: string, phase = "1") {
  const { cwd, home, bin, sessionPath, replies } = host;
  writeFileSync(sessionPath, JSON.stringify({ ...host.session, sessionId: session, status: "busy" }));
  replies["thread/loaded/list"] = { data: [], nextCursor: null };
  const dir = join(home, ".claude/projects/-fixture");
  mkdirSync(dir, { recursive: true });
  const turns = nativeTurns(join(dir, session + ".jsonl"), cwd, session);
  const tools = join(home, "claude-package/skills/spec/tools");
  async function invoke(command: ClaudeManagedRequest, grant?: FixtureGrant, stop = false) {
    const preload = grant ? "tests/claude-managed-request-child.ts" : "runtime/claude/managed-request-entry.ts";
    const child = Bun.spawn([process.execPath, "--preload", join(tools, preload), join(tools, "spec.ts"), "context", "-"], {
      cwd, stdin: Buffer.from(JSON.stringify(command)), stdout: "pipe", stderr: "pipe", timeout: 120_000,
      env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "spec-tests",
        GIT_AUTHOR_EMAIL: "fixture@example.com", GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        ...(grant && { FIXTURE_GRANT: JSON.stringify(grant) }),
        ...(stop && { FIXTURE_STOP_BEFORE_SEND: "1" }),
      },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    assert(out, err);
    const result: Reply = JSON.parse(out);
    assert.equal(code, result.ok ? 0 : 1, err);
    assert(!out.includes('"nonce"') && !out.includes('"selectionId"'));
    return result;
  }
  let completed: string;
  let question: string;
  const resume = { action: "resume", request: "resume alpha phase " + phase } as const;
  const refs = () => copy.git("ls-remote", "origin");
  async function preview(command: ClaudeManagedRequest) {
    const before = refs();
    const id = turns.user(command.request);
    if (command.action === "resume") completed = id;
    const result = await invoke(command);
    if (!result.ok) throw Error(command.action + " preview: " + result.reason);
    assert(result.value.kind === (command.action === "resume" ? "orientation" : "proposal"));
    question = result.value.question;
    assert.equal(refs(), before);
    turns.final(question);
    return question;
  }
  async function confirm(command: ClaudeManagedRequest, answer: string, note?: string, purpose?: FixtureGrant["purpose"]) {
    checkQuestion(question, answer, phase);
    const turn = turns.user(answer);
    const grant: FixtureGrant = { action: command.action, session, generation, completed, turn, note, phase, purpose,
      head: copy.git("rev-parse", "HEAD"), approved: true, unanswered: false };
    const before = refs();
    assert(!(await invoke(command)).ok);
    if (purpose) {
      assert(!(await invoke(command, { ...grant, purpose: purpose === "sync" ? "start" : "sync" })).ok);
      assert(!(await invoke(command, { ...grant, approved: false })).ok);
    }
    assert.equal(refs(), before);
    const result = await invoke(command, grant);
    if (!result.ok) throw Error(command.action + " confirm: " + result.reason);
    turns.final(result.value.kind === "working" ? result.value.pack : result.value.kind);
    return result.value;
  }
  return {
    orient: () => preview({ ...resume, step: "preview" }),
    first: (purpose: "sync" | "start") => confirm({ ...resume, step: "confirm" },
      purpose === "sync" ? "Yes, sync" : "Yes, start", undefined, purpose),
    async confirm() {
      const result = await confirm({ ...resume, step: "confirm" }, "Yes, resume");
      assert(result.kind === "working");
      return result.pack;
    },
    async write(note: string) {
      const op = { action: "file-note", request: "handoff alpha " + phase, note } as const;
      assert((await preview({ ...op, step: "preview" })).includes(JSON.stringify(note)));
      assert.equal((await confirm({ ...op, step: "confirm" }, "Yes, write the local note", note)).kind, "note-saved");
    },
    async retry(note: string) {
      const request = "handoff alpha 1";
      const ask = { action: "handoff", request, step: "preview" } as const;
      const send = { ...ask, step: "confirm" } as const;
      const state = join(cwd, ".git/spec-board");
      const mirror = join(cwd, claimPath);
      const held = readFileSync(mirror, "utf8");
      const before = refs();
      const initial = await preview(ask);
      assert(initial.includes("Yes, publish and hand off"));
      const first: FixtureGrant = { action: "handoff", session, generation, completed, note,
        head: copy.git("rev-parse", "HEAD"), turn: turns.user("Yes, publish and hand off"), approved: true, unanswered: false };
      assert(!(await invoke(send)).ok);
      assert(!readdirSync(state).some(n => n.endsWith(".handoff")));
      assert(!(await invoke(send, first, true)).ok);
      const found = readdirSync(state).filter(n => n.endsWith(".handoff"));
      assert.equal(found.length, 1);
      const marker = join(state, found[0]!);
      const bytes = readFileSync(marker, "utf8");
      const { claude } = JSON.parse(bytes);
      assert.equal(claude.turn, first.turn);
      assert.match(claude.digest, /^[a-f0-9]{64}$/);
      assert(!existsSync(join(state, "workspace.lock")));
      assert(!existsSync(join(state, "handoff-intents")));
      assert(!(await invoke(send, first)).ok);
      turns.final("Publication interrupted. Keep the claim.");
      const second = await preview(ask);
      assert(second.includes("one new send") && second.includes("Yes, retry and hand off"));
      assert(second.includes(first.head) && second.includes(JSON.stringify(note)) && second !== initial);
      const turn = turns.user("Yes, retry and hand off");
      const grant = { ...first, turn, retryOf: first.turn };
      assert(!(await invoke(send)).ok);
      assert(!(await invoke(send, { ...first, turn })).ok);
      assert(!(await invoke(send, { ...grant, approved: false })).ok);
      assert.equal(refs(), before);
      assert.equal(readFileSync(mirror, "utf8"), held);
      const result = await invoke(send, grant);
      if (!result.ok) throw Error(result.reason);
      assert(result.value.kind === "closed" && result.value.verdict.kind === "unopened");
      const after = refs();
      assert(!(await invoke(send, grant)).ok);
      assert.equal(refs(), after);
      assert.equal(readFileSync(marker, "utf8"), bytes);
      assert.equal(readdirSync(join(state, "handoff-intents")).length, 1);
      assert.equal(readdirSync(join(cwd, ".git")).filter(n => n.startsWith("spec-driven-handoff-retry-")).length, 1);
    },
    async publish(note: string, joined: boolean) {
      const request = "handoff alpha " + phase;
      const op = joined ? { action: "publish", request, note } as const : { action: "handoff", request } as const;
      const prompt = await preview({ ...op, step: "preview" });
      assert(prompt.includes(JSON.stringify(note)) && prompt.includes(copy.git("rev-parse", "HEAD")));
      const result = await confirm({ ...op, step: "confirm" }, "Yes, publish and hand off", note);
      assert(result.kind === "closed" && result.verdict.kind === "unopened");
      const before = refs();
      assert(!(await invoke({ ...op, step: "preview" })).ok);
      assert.equal(refs(), before);
    },
  };
}

export async function managedClaudeFirstStart(repo: TestRepo, branch: string) {
  const copy = repo.clone("next-claude");
  copy.git("switch", "-q", "--track", "origin/" + branch);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const sha = (ref: string) => remote("rev-parse", ref);
  const main = sha("main");
  const first = sha(branch);
  const path = "docs/specs/alpha/in-flight/phase-2.md";
  const claim = claimRef("alpha", "2");
  const tree = createTree("next-claude-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    assert(assets.ok);
    await checkInstalledRestart(copy, home, assets.value, async host => {
      await checkHostRestart(host);
      const state = join(host.cwd, ".git/spec-board");
      const floor = readFileSync(join(state, "writer-floor.json"), "utf8");
      const { generation } = JSON.parse(floor);
      writeFileSync(join(host.bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
      const log = join(home, "sends");
      traceJoinedPushes(host.bin, log, host.cwd, repo.origin);
      const calls = () => readFileSync(log, "utf8").trimEnd().split("\n");
      const id = crypto.randomUUID();
      const actor = legacyClaudeRef(id);
      const sender = claude(host, copy, id, generation, "2");
      const mirror = claimFile(join(state, "claims"), "alpha", "2");
      const clear = () => {
        assert.equal(remote("for-each-ref", claim), "");
        assert.equal(remote("ls-tree", RECORD_REF, "--", "sessions/"), "");
        assert(!existsSync(mirror));
      };
      const sync = await sender.orient();
      for (const part of ["First start", "Continue review", main, first, "Yes, sync"]) assert(sync.includes(part), sync);
      clear();
      assert(!existsSync(log) && !existsSync(join(host.cwd, path)));
      const linked = await sender.first("sync");
      assert(linked.kind === "reorient");
      assert.equal(linked.head, sha(branch));
      assert.equal(remote("show", "-s", "--format=%P", linked.head), first + " " + main);
      assert.equal(sha(linked.head + "^{tree}"), sha(first + "^{tree}"));
      assert.equal(sha("main"), main);
      clear();
      const pushed = calls();
      assert.equal(pushed.length, 3);
      const temporary = pushed[0]!.split(" ").at(-1)!.split(":")[0]!;
      const row = JSON.parse(remote("log", "-1", "--format=%B", temporary));
      assert.deepEqual(row.ref, actor);
      assert.equal(row.phase, "2");
      assert(pushed[1]!.includes("--force-with-lease=refs/heads/" + branch + ":" + first));
      assert(pushed[2]!.includes("--force-with-lease=" + claim + ":" + temporary));
      const start = await sender.orient();
      for (const part of ["First start", "Continue review", linked.head, "start shared execution"]) assert(start.includes(part), start);
      clear();
      assert.equal(calls().length, 3);
      assert((await sender.first("start")).kind === "working");
      const lease = sha(claim);
      assert.notEqual(lease, temporary);
      assert.deepEqual(JSON.parse(readFileSync(mirror, "utf8")).ref, actor);
      assert.deepEqual(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(actor))).ref, actor);
      assert(!existsSync(join(host.cwd, path)));
      copy.write("src/two.ts", "export const second = true;\n");
      copy.commitAll("Claude phase two work");
      const note = "Claude completed the second review.\n";
      await sender.write(note);
      copy.git("add", "--", path);
      copy.git("commit", "-qm", "first phase two note", "--only", "--", path);
      await sender.publish(note, false);
      clear();
      assert(calls().at(-2)!.includes("--force-with-lease=" + claim + ":" + lease));
      assert.equal(sha(branch), copy.git("rev-parse", "HEAD"));
      assert.equal(sha("main^1"), main);
      assert.equal(remote("diff", "--name-only", main, "main"), path);
      assert.equal(sha("main:" + notePath), sha(main + ":" + notePath));
      assert.equal(sha(branch + ":" + path), sha("main:" + path));
      assert.equal(remote("show", "main:" + path), note.trim());
      assert.equal(remote("ls-tree", "main", "--", "src/"), "");
      assert.equal(readFileSync(join(state, "writer-floor.json"), "utf8"), floor);
    });
  } finally { tree.cleanup(); }
}

export async function managedClaudeRetry(repo: TestRepo) {
  const { target } = fixture(repo, "main");
  const copy = repo.clone("retry");
  copy.git("switch", "-q", "--track", "origin/" + target.branch);
  const tree = createTree("cmr-retry-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    assert(assets.ok);
    await checkInstalledRestart(copy, home, assets.value, async host => {
      await checkHostRestart(host);
      const state = join(host.cwd, ".git/spec-board");
      const floor = readFileSync(join(state, "writer-floor.json"), "utf8");
      const { generation } = JSON.parse(floor);
      writeFileSync(join(host.bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
      const sender = claude(host, copy, crypto.randomUUID(), generation);
      assert((await sender.orient()).includes("Continue here."));
      await sender.confirm();
      copy.write("src/alpha.ts", "export const continued = true;\n");
      copy.commitAll("continue the phase");
      const note = "Review the remaining checks.\n";
      await sender.write(note);
      copy.git("commit", "-m", "separate handoff note", "--only", "--", notePath);
      await sender.retry(note);
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      assert.equal(remote("rev-parse", target.branch), copy.git("rev-parse", "HEAD"));
      assert.equal(remote("show", "main:" + notePath), note.trim());
      assert.equal(remote("for-each-ref", claimRef("alpha", "1")), "");
      assert.equal(remote("ls-tree", RECORD_REF, "--", "sessions/"), "");
      assert(!existsSync(join(host.cwd, claimPath)));
      assert.equal(readFileSync(join(state, "writer-floor.json"), "utf8"), floor);
    });
  } finally { tree.cleanup(); }
}

// The caller owns the disposable repo. Reuse the existing Git fixture without widening the test allowlist.
export async function managedRequestTrial(repo: TestRepo, runner: Runner, scenario: "branch" | "joined" | "main") {
  const joined = scenario === "joined";
  const { target } = joined ? joinedFixture(repo, runner) : fixture(repo, scenario);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => repo.git("ls-remote", "origin");
  const route = scenario === "branch" ? ["codex", "claude", "codex"] : scenario === "main" ? ["claude", "codex"] : ["claude", "codex", "claude"];
  let incoming = joined ? "Previous." : "Continue here.";
  for (const [index, runtime] of route.entries()) {
    const copy = repo.clone("receive-" + index);
    copy.git("switch", "-q", "--track", "origin/" + target.branch);
    const tree = createTree("cmr-");
    try {
      const home = realpathSync(tree.root);
      const root = join(home, "codex-package");
      copyCandidateFiles(root);
      const assets = inspectCandidate(root);
      assert(assets.ok);
      const origin = claimOriginKey(gitAt(copy.dir, runner));
      assert(origin.ok && origin.value);
      const session = crypto.randomUUID();
      await checkInstalledRestart(copy, home, assets.value, async host => {
        const generation = crypto.randomUUID();
        writeFileSync(join(host.bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
        const installations = [{ source: CLAUDE_CODE_SOURCE, candidate: { ...assets.value, root: join(home, "claude-package") } },
          { source: LOCAL_CODEX, candidate: assets.value }];
        copy.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
        const port = runtime === "claude" ? claude(host, copy, session, generation) : codexPort(host, session);
        const before = refs();
        const mirror = join(copy.dir, claimPath);
        const claim = claimRef("alpha", "1");
        const pack = await port.orient(scenario === "main" && index > 0);
        assert(pack.includes("Stage A") && pack.includes(incoming));
        assert.equal(refs(), before);
        assert(!existsSync(mirror));
        if (index === route.length - 1) return;
        assert((await port.confirm(false))?.includes(incoming));
        assert(refs().includes(claim));
        assert(readFileSync(mirror, "utf8").includes(session));
        const held = refs();
        const note = "Continue from " + runtime + " chunk " + index + ".\n";
        copy.write("src/alpha.ts", "export const chunk = " + index + ";\n");
        copy.commitAll("useful work");
        if (!joined) {
          await port.write(note);
          assert.equal(copy.git("status", "--porcelain"), "M " + notePath);
          copy.commitAll("handoff note");
        }
        assert.equal(refs(), held);
        await port.publish(note, joined);
        assert.equal(remote("rev-parse", target.branch), copy.git("rev-parse", "HEAD"));
        assert(!existsSync(mirror) && !refs().includes(claim));
        if (scenario !== "branch") assert.equal(remote("ls-tree", RECORD_REF, "--", "sessions/"), "");
        if (joined) {
          const phase = JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1")));
          assert.equal(phase.handoff.note, note);
          assert.equal(phase.handoff.by, session);
        } else assert.equal(remote("show", (scenario === "main" ? "main" : target.branch) + ":" + notePath), note.trim());
        incoming = note.trim();
      });
    } finally { tree.cleanup(); }
  }
  console.log(scenario, route.join(" -> "), "verified");
}
