import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { notOpenedPrDoc, prBranch } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { RuntimeId } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import type { Held, Outcome, Step } from "./parallel-handoff-child";
import { activePeers } from "./parallel-handoff-native";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { createTree, joinedFiles } from "./tree";

const spec = "alpha";
const branches = { claude: prBranch(spec, "A"), codex: prBranch(spec, "B") };
const phases = { claude: "1", codex: "2" };
const runtimes = ["claude", "codex"] as const;

export function seedParallel(repo: TestRepo, runner: Runner, native = false, progress = false) {
  const rows = ["A", "B"].map((pr, i) => phaseDoc({ ...(!native || i ? { pr } : {}), id: String(i + 1), needs: [],
    ...(progress && { tasks: [task({ id: (i + 1) + ".1", text: "Verify source " + pr }),
      task({ id: (i + 1) + ".2", text: "Continue phase " + pr })] }),
    handoff: { note: "Continue " + pr + ".\n", by: "peer", at: "2026-11-11T21:00:00Z" } }));
  joinedFiles(repo, rows);
  if (progress) {
    repo.write("src/alpha.ts", "export const alpha = 1;\n");
    repo.write("src/beta.ts", "export const beta = 2;\n");
  }
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.commitAll("independent phases");
  const groups = [native ? "default" : "A", "B"];
  repo.git("push", "-q", "origin", "main", ...groups.map(group => "HEAD:refs/heads/" + prBranch(spec, group)));
  const metadata = progress ? { [META_PATH]: { layout: RECORD_LAYOUT } } : {};
  const fields = progress ? { joinedFrom: repo.git("rev-parse", "HEAD") } : {};
  const docs = { ...metadata, ...joinedDocs(spec, rows, { layout: RECORD_LAYOUT, ...fields }), ...Object.fromEntries(
    groups.map(group => [prDocPath(spec, group), notOpenedPrDoc(spec, group)])) };
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing record");
  const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "join both phases");
  if (!commit.ok || port.push(commit.value, { kind: "absent" }).kind !== "pushed") throw Error("join failed");
}

async function trial(repo: TestRepo, runner: Runner) {
  seedParallel(repo, runner);
  const copies = { claude: repo.clone("one"), codex: repo.clone("two") };
  for (const copy of Object.values(copies)) copy.git("switch", "-q", "--track", "origin/" + branches.claude);
  const paths = { claude: realpathSync(copies.claude.dir), codex: realpathSync(copies.codex.dir) };
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const main = remote("rev-parse", "main");
  const board = () => remote("rev-parse", RECORD_REF);
  const phase = (runtime: RuntimeId) => phaseDocPath(spec, phases[runtime]);
  const read = (file: string) => remote("show", RECORD_REF + ":" + file);
  const refs = () => remote("show-ref");
  const claim = (runtime: RuntimeId) => claimRef(spec, phases[runtime]);
  const mirror = (runtime: RuntimeId) => claimFile(join(paths[runtime], ".git/spec-board/claims"), spec, phases[runtime]);
  const tree = createTree("parallel-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    await checkInstalledRestart(copies.claude, home, assets.value, async host => {
      const { bin, replies, sessionPath, session, sessionId: id } = host;
      const claude = { ...assets.value, root: join(home, "claude-package") };
      const codex = assets.value;
      const installations = [{ source: CLAUDE_CODE_SOURCE, candidate: claude }, { source: LOCAL_CODEX, candidate: codex }];
      const users = { claude: { source: CLAUDE_CODE_SOURCE, id }, codex: { source: LOCAL_CODEX, id } };
      const generation = { claude: crypto.randomUUID(), codex: crypto.randomUUID() };
      for (const runtime of runtimes) {
        const origin = claimOriginKey(gitAt(paths[runtime], runner));
        if (!origin.ok || !origin.value) throw Error("missing fixture origin");
        copies[runtime].write(".git/spec-board/writer-floor.json", JSON.stringify({
          schemaVersion: 1, generation: generation[runtime], installations, originKey: origin.value,
        }));
      }
      writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
      writeFileSync(sessionPath, JSON.stringify({ ...session, status: "busy" }));
      const init = { type: "system", subtype: "init", session_id: id, cwd: paths.claude, uuid: "init-claude",
        plugins: [{ name: "spec-driven", source: "spec-driven@spec-driven-marketplace", path: claude.root, version: claude.version }] };
      const loaded = { ref: users.claude, cwd: paths.claude };
      const claudeRow: WriterSelectionSession = { ...loaded, active: { kind: "claude-init", uuid: init.uuid },
        receipts: [{ ...loaded, kind: "claude-init", init, assetsAtLoad: claude }] };
      const catalog = (name: string) => ({ name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md"),
        pluginId: "spec-driven@spec-driven-marketplace", enabled: true });
      replies["skills/list"] = ({ cwds: [cwd] }: { cwds: string[] }) => ({ data: [
        { cwd, skills: ["spec", "spec-execute", "spec-handoff"].map(catalog), errors: [] },
      ] });
      const turns: { id: string; status: string; items: unknown[] }[] = [];
      replies["thread/read"] = { thread: { ...nativeThread(id, paths.codex).thread, status: { type: "active", activeFlags: [] }, turns } };
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });
      function select(turnId: string, name: string, text: string) {
        const last = turns.at(-1);
        if (last) last.status = "completed";
        const { path, name: skillName } = catalog(name);
        const skill = { type: "skill", path, name: skillName };
        const messageId = turnId + "-message";
        const turn = { id: turnId, status: "inProgress",
          items: [{ type: "userMessage", id: messageId, content: [skill, { type: "text", text }] }] };
        turns.push(turn);
        const row = { ref: users.codex, cwd: paths.codex };
        const observed = { threadId: id, cwd: row.cwd, turnId, messageId, skill };
        const codexRow: WriterSelectionSession = { ...row, active: { kind: "codex-skill", turn },
          receipts: [{ ...row, assetsAtLoad: codex, kind: "codex-skill", observed }] };
        return codexRow;
      }
      let codexRow = select("competing", "spec-execute", "alpha 1");
      async function invoke(runtime: RuntimeId, action: Step["action"], held?: Held, tip = board()): Promise<Outcome> {
        const competing = action === "compete";
        const owner = competing ? "claude" : runtime;
        const target = { spec, phase: phases[owner], branch: branches[owner], head: main, defaultBranch: "main", docs: "main" } as const;
        const turn = runtime === "codex" ? turns.at(-1)!.id : runtime + "-" + action;
        const base = { target, runtime, generation: generation[runtime], selections: { claude: claudeRow, codex: codexRow }, turn };
        const step: Step = action === "publish" ? { ...base, action, held: held!, board: tip, main,
          note: "Work from " + runtime + ".\n", phaseVersion: remote("rev-parse", tip + ":" + phase(runtime)) } : { ...base, action };
        const file = join(runtime === "claude" ? claude.root : codex.root, "skills/spec/tools/tests/parallel-handoff-child.ts");
        const child = Bun.spawn([process.execPath, file, JSON.stringify(step)], {
          cwd: paths[runtime], stdout: "pipe", stderr: "pipe", timeout: 120_000, env: {
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
            CODEX_THREAD_ID: runtime === "codex" ? id : "", GIT_ALLOW_PROTOCOL: "file",
            GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "tests@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "tests@example.com",
          },
        });
        const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, runtime + " " + action + " " + err + out).toBe(0);
        return JSON.parse(out);
      }
      const a = await invoke("claude", "take");
      if (a.kind !== "held") throw Error("missing first claim");
      const first = refs();
      expect((await invoke("codex", "compete")).kind).toBe("contested");
      expect(refs()).toBe(first);
      expect(existsSync(claimFile(join(paths.codex, ".git/spec-board/claims"), spec, "1"))).toBeFalse();
      copies.codex.git("switch", "-q", "--track", "origin/" + branches.codex);
      codexRow = select("codex-take", "spec-execute", "alpha 2");
      expect((await invoke("codex", "missing-peer")).kind).toBe("incomplete");
      expect(refs()).toBe(first);
      const b = await invoke("codex", "take");
      if (b.kind !== "held") throw Error("missing second claim");
      for (const runtime of runtimes) {
        const owner = { ref: users[runtime], workspace: paths[runtime], branch: branches[runtime] };
        expect(JSON.parse(remote("log", "-1", "--format=%B", claim(runtime)))).toMatchObject(owner);
        expect(JSON.parse(readFileSync(mirror(runtime), "utf8"))).toMatchObject(owner);
        expect(JSON.parse(read(sessionDocPath(users[runtime])))).toMatchObject({ ref: users[runtime], host: hostname(), planVersion: 1 });
        copies[runtime].write("src/" + runtime + ".ts", "export const phase = " + phases[runtime] + ";\n");
        copies[runtime].commitAll("parallel work in " + runtime);
      }
      const heldBoard = board();
      const retained = () => [remote("rev-parse", claim("codex")), readFileSync(mirror("codex"), "utf8"),
        read(sessionDocPath(users.codex)), read(phase("codex")), copies.codex.git("rev-parse", "HEAD")];
      const pending = retained();
      codexRow = select("before-publication", "spec-handoff", "alpha 2");
      expect((await invoke("claude", "publish", a.held, heldBoard))).toMatchObject({ kind: "published" });
      expect(retained()).toEqual(pending);
      expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath(users.claude))).toBe("");
      const published = refs();
      const firstNote = read(phase("claude"));
      expect(board()).not.toBe(heldBoard);
      expect((await invoke("codex", "publish", b.held, heldBoard)).kind).toBe("refused");
      expect(refs()).toBe(published);
      expect(retained()).toEqual(pending);
      codexRow = select("fresh-publication", "spec-handoff", "alpha 2");
      expect(await invoke("codex", "publish", b.held)).toMatchObject({ kind: "published" });
      expect(read(phase("claude"))).toBe(firstNote);
      for (const runtime of runtimes) {
        expect(JSON.parse(read(phase(runtime)))).toMatchObject({ handoff: { note: "Work from " + runtime + ".\n",
          actor: { ref: users[runtime], host: hostname() } } });
        expect(remote("rev-parse", branches[runtime])).toBe(copies[runtime].git("rev-parse", "HEAD"));
        expect(remote("diff", "--name-only", main, branches[runtime])).toBe("src/" + runtime + ".ts");
        expect(existsSync(mirror(runtime))).toBeFalse();
        expect(listOutbox(outboxDir(join(paths[runtime], ".git")))).toBeEmpty();
        expect(copies[runtime].git("status", "--porcelain")).toBe("");
      }
      expect(remote("rev-parse", "main")).toBe(main);
      expect(remote("for-each-ref", CLAIM_REFS)).toBe("");
      expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
    });
  } finally { tree.cleanup(); }
}

export function parallelHandoffChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  describe("active peer selection", () => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("peer-selection-"); seedParallel(repo, runner, true); });
    afterAll(() => repo?.cleanup());
    test("native adapters validate the other checkout's completed entry", () => activePeers(repo, runner), 480_000);
  });
  describe("parallel joined handoff", () => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("parallel-phase-"); });
    afterAll(() => repo?.cleanup());
    test("two installed hosts preserve separate phases across a stale and refreshed handoff", () => trial(repo, runner), 480_000);
  });
}
