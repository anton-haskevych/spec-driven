import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractivePrEvidence } from "../launch/interactive-pr";
import type { runInteractiveRequest } from "../launch/interactive-request";
import { interactiveFile, pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import { verifyClaudeWitness } from "./interactive-claude-witness";
import type { runInteractiveController } from "../runtime/codex/interactive-controller";
import type { receiveInteractiveLaunch } from "../runtime/codex/interactive-receiver";
import type { runReceivedExecute } from "../runtime/codex/interactive-receiver-execute";
import type { runNativeExecute } from "../runtime/codex/native-execute";
import type { runManagedRequest } from "../runtime/codex/managed-request";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { heldControllerFixture } from "./held-controller-fixture";
import { heldStatusFlow } from "./held-status-flow";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { launchLab } from "./installed-launch-lab";
import { isolatedClaudeLaunch } from "./installed-claude-launch-cases";
import { receiverProgress } from "./interactive-request-progress";
import { managedFixture } from "./managed-tree-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { prView } from "./pr-factories";
import { claimDocument } from "./runtime-claim-factories";
import { createTree } from "./tree";

type Response = Awaited<ReturnType<typeof runInteractiveRequest>>;
interface Turn { id: string; status: string; items: unknown[] }

export function interactiveRequestCases(repoWithOrigin: (prefix: string, branch: string, folder: "pilot") => TestRepo, runner: Runner) {
  describe("private interactive request", () => {
    let repo: TestRepo;
    let fixture: ReturnType<typeof managedFixture>;
    const args = ["launch", "execute", "alpha", "1"];
    beforeAll(() => {
      repo = repoWithOrigin("launch-controller-", "main", "pilot");
      repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
      repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
      repo.write("docs/specs/alpha/reviews/first.md", "Reviewed.\n");
      repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work → `phases/phase-1.md`\n"
        + "- [ ] Phase 2 — Later → `phases/phase-2.md`\n");
      repo.write("docs/specs/alpha/phases/phase-1.md", "---\npr: A\n---\n# Phase 1\n\n## Deliverables\n- [ ] item\n");
      repo.write("docs/specs/alpha/phases/phase-2.md", "---\npr: A\n---\n# Phase 2\n\n## Deliverables\n- [ ] later\n");
      repo.commitAll("open alpha");
      fixture = managedFixture(repo, "feat/alpha-pr-a");
    });
    beforeEach(() => fixture.snapshot.restore());
    afterAll(() => fixture.snapshot.cleanup());

    async function scenario(override: boolean, lose: boolean, flow?: "progress" | "isolated" | "idle" | "notLoaded" | "held" | "claude-lab") {
      const held = flow === "held";
      const progress = !!flow && !held;
      const isolated = progress && flow !== "progress";
      const pause = flow === "idle" || flow === "notLoaded" ? flow : undefined;
      const tree = createTree("lr-");
      let lab: ReturnType<typeof launchLab> | undefined;
      try {
        const { project, linked, target } = fixture;
        if (held) {
          for (const path of ["progress.md", "phases/phase-1.md", "phases/phase-2.md"]) {
            const file = "docs/specs/alpha/" + path;
            linked.write(file, readFileSync(join(linked.dir, file), "utf8").replaceAll("[ ]", "[x]"));
          }
          linked.commitAll("Finish the group on its PR branch");
        }
        if (lose) {
          linked.write("feature", "current branch");
          linked.commitAll("assigned feature branch");
        }
        const head = linked.git("rev-parse", "HEAD");
        linked.git("push", "-q", "origin", target.branch);
        const home = realpathSync(tree.root);
        const qa = realpathSync(repo.root);
        const root = isolated ? join(qa, "home/candidate") : join(home, "codex-package");
        copyCandidateFiles(root);
        const assets = inspectCandidate(root);
        if (!assets.ok) throw Error(assets.reason);
        const { revision, version } = assets.value;
        const origin = claimOriginKey(gitAt(project, runner));
        if (!origin.ok || !origin.value) throw Error("missing origin");
        const installations = [
          { source: CLAUDE_CODE_SOURCE, candidate: {
            root: isolated ? join(qa, "peer-git-home/candidate") : join(home, "claude-package"), version, revision,
          } },
          { source: LOCAL_CODEX, candidate: { root, version, revision } },
        ];
        const floor = { schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey: origin.value };
        repo.write(".git/spec-board/writer-floor.json", JSON.stringify(floor));
        await checkInstalledRestart(repo, home, assets.value, async ({ bin, sessionId, replies }) => {
          if (isolated) lab = launchLab(qa, home, bin, assets.value);
          writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
          const tool = join(root, "skills/spec/tools");
          const childScript = join(tool, "tests/interactive-request-child.ts");
          const requested = held ? ["launch", "babysit", "alpha", "A", "hold"] : args;
          const command = override ? [...requested, "--host", "claude"] : requested;
          const pr: InteractivePrEvidence["pr"] = { ...prView({ number: 875, headRefName: target.branch, headRefOid: head }),
            origin: target.base.url, crossRepository: false, baseRefOid: target.base.head, labels: [], review: "none", deployment: "clear" };
          const cli = held ? heldControllerFixture(home, project, { ...pr, review: "approved" }, runner) : undefined;
          if (cli) {
            repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ ...floor, originKey: cli.originKey }));
            cli.evidence();
          }
          const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
          const request = { type: "text", text: command.join(" ") };
          const original: Turn = { id: "initial", status: "inProgress", items: [{ type: "userMessage", id: "request", content: [skill, request] }] };
          const turns = [original];
          const busy = { type: "active", activeFlags: [] };
          const caller = { ...nativeThread(sessionId, project).thread, ephemeral: false, threadSource: null, status: busy, turns };
          const fresh = { ...nativeThread("fresh", target.path).thread, ephemeral: false, threadSource: null,
            name: "", turns: [] as Turn[], status: { type: "idle" } };
          const started: string[] = [];
          const starts: unknown[] = [];
          const sentTurn = Promise.withResolvers<void>();
          const loaded = [sessionId];
          replies["thread/loaded/list"] = { data: loaded, nextCursor: null };
          replies["thread/read"] = ({ threadId }: { threadId: string }) => ({ thread: threadId === sessionId ? caller : fresh });
          replies["thread/turns/list"] = ({ threadId, limit }: { threadId: string; limit: number }) => ({
            data: (threadId === sessionId ? turns : fresh.turns).toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })),
            nextCursor: null,
          });
          replies["thread/items/list"] = () => ({ data: [{ turnId: "first", item: fresh.turns[0]?.items[0] }], nextCursor: null });
          replies["skills/list"] = ({ cwds }: { cwds: string[] }) => ({ data: [{ cwd: cwds[0], errors: [], skills: [
            { name: skill.name, path: skill.path, pluginId: "spec-driven@spec-driven-marketplace", enabled: true },
          ] }] });
          replies["thread/start"] = (params: { cwd: string }) => {
            starts.push(params);
            const { cwd } = params;
            loaded.push(fresh.id);
            started.push(cwd);
            return { cwd, thread: fresh };
          };
          replies["thread/name/set"] = ({ name }: { name: string }) => { fresh.name = name; return {}; };
          replies["turn/start"] = ({ input }: { input: unknown[] }) => {
            fresh.status = busy;
            fresh.turns.push({ id: "first", status: "inProgress", items: [{ type: "userMessage", id: "first-user", content: input }] });
            sentTurn.resolve();
            if (!lose && !progress) return { turn: { id: "first", status: "inProgress" } };
          };
          async function commandResult(receiver: boolean, bridge: boolean, args: string[]) {
            const [PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME, PROOF_REVISION, PROOF_ROOT] = lab?.setup ?? [];
            const child = Bun.spawn([process.execPath, ...args], {
              cwd: receiver ? target.path : project, stdout: "pipe", stderr: "pipe", timeout: bridge ? 210_000 : 120_000, env: {
                ...(args[0] === "--preload" && { PROOF_CODEX_HOME, PROOF_SOCKET, PROOF_CLAUDE_HOME, PROOF_REVISION, PROOF_ROOT }),
                HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: receiver ? fresh.id : sessionId,
                GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", TMUX: bridge ? "" : "fixture",
                GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
                GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
              },
            });
            const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
            return { out, error, code };
          }
          async function run<T extends "controller" | "receive" | "execute" | "direct" | "managed" | "launch" | "accept">(mode: T, argv: string[] = []) {
            const receiver = mode !== "controller" && mode !== "launch";
            const bridge = mode === "launch" || mode === "accept" || (isolated && mode === "managed");
            const controller = join(tool, mode === "launch" ? "tests/confirmed-controller-child.ts" : "runtime/codex/interactive-controller.ts");
            const script = !bridge ? [childScript, override && lose && mode === "controller" ? "timeout" : mode] : !lab ? [controller]
              : mode === "accept" ? ["--preload", join(tool, "tests/installed-launch-receiver.ts"), controller]
              : [join(tool, "tests/installed-launch-proof.ts"), ...lab.setup];
            const driver = cli && mode === "launch" ? [join(tool, "runtime/codex/held-controller.ts")]
              : held && mode === "controller" ? [join(tool, "tests/interactive-hold-child.ts"), "stub"] : script;
            const { out, error, code } = await commandResult(receiver, bridge, [...driver, ...argv]);
            type Bridge = Awaited<ReturnType<typeof runInteractiveController>>;
            type Results = { controller: Response; receive: Awaited<ReturnType<typeof receiveInteractiveLaunch>>;
              execute: Awaited<ReturnType<typeof runReceivedExecute>>; direct: Awaited<ReturnType<typeof runNativeExecute>>;
              managed: Awaited<ReturnType<typeof runManagedRequest>>; launch: Bridge; accept: Bridge };
            const result: { result: Results[T]; calls: string[][] } = bridge ? { result: JSON.parse(out), calls: [] } : JSON.parse(out);
            expect(code, error + out).toBe(bridge && !result.result.ok ? 1 : 0);
            return result;
          }
          const invoke = (...prefix: string[]) => run("controller", [...prefix, ...command]);
          const state = join(project, ".git/spec-board");
          const pending = () => pendingInteractiveLaunches(state);
          if (cli) {
            const launch = (...prefix: string[]) => run(override ? "controller" : "launch", [...prefix, ...command]);
            const { evidence } = cli;
            if (!override) {
              for (const state of ["CLOSED", "MERGED"]) {
                evidence({ state });
                expect((await launch()).result).toMatchObject({ ok: false, status: "blocked" });
              }
              expect(readFileSync(join(home, "pr-reads"), "utf8")).toBe("read\nread\n");
              expect(pending()).toEqual({ ok: true, value: [] });
              evidence();
            }
            const preview = await launch();
            if (!preview.result.ok || preview.result.value.kind !== "question") throw Error(JSON.stringify(preview));
            const text = preview.result.value.finalAnswer;
            expect(text).toContain("PR #875");
            expect(text).toContain(head);
            expect(text).toContain("group A");
            expect(text).toContain("hold for review");
            expect(text).toContain(override ? "claude" : "codex");
            original.status = "completed";
            original.items.push({ id: "question", type: "agentMessage", phase: "final_answer", text });
            const answer = { type: "text", text: "Yes, launch" };
            turns.push({ id: "reply", status: "inProgress", items: [{ id: "answer", type: "userMessage", content: [answer] }] });
            const refs = repo.git("ls-remote", "--refs", "origin");
            if (override) {
              const sent = await launch("reply");
              const attempt = pending();
              if (!attempt.ok || !attempt.value[0]) throw Error(JSON.stringify(sent));
              const id = attempt.value[0].id;
              expect(sent.result).toMatchObject({ ok: false, status: "pending", acknowledged: true });
              expect(sent.calls).toEqual([["tmux", "new-window", "-d", "-n", "alpha babysit A", "-c", target.path,
                "claude --session-id " + id + " -n 'alpha babysit A' '/spec-driven:spec babysit alpha A hold'"]]);
              await verifyClaudeWitness(home, target.path, id, answer, async () => {
                const result = await invoke("reconcile");
                expect(result.calls).toBeEmpty();
                return result.result;
              }, async () => {
                fresh.cwd = target.path;
                loaded.push(fresh.id);
                expect((await invoke("reconcile")).result.ok).toBeFalse();
                loaded.pop();
              }, { home, project, linked, pr, original: refs });
              expect(starts).toBeEmpty();
              expect(pending()).toMatchObject({ ok: true, value: [{ observed: { ref: { id, source: CLAUDE_CODE_SOURCE } } }] });
              return;
            }
            const move = join(home, "move-head");
            writeFileSync(move, "");
            expect((await launch("reply")).result.ok).toBeFalse();
            rmSync(move);
            evidence({ number: 876 });
            expect((await launch("reply")).result.ok).toBeFalse();
            evidence();
            expect(pending()).toEqual({ ok: true, value: [] });
            expect(starts).toBeEmpty();
            const sent = launch("reply");
            const delivered = await Promise.race([sentTurn.promise.then(() => true), sent.then(() => false)]);
            if (!delivered) throw Error(JSON.stringify(await sent));
            const first = fresh.turns[0]?.items[0];
            if (!isRecord(first) || !Array.isArray(first.content) || !isRecord(first.content[0])) throw Error("no first turn");
            const message = first.content[0];
            if (typeof message.text !== "string") throw Error("missing envelope");
            const envelope = message.text;
            expect(envelope).toContain("babysit alpha A hold");
            expect(envelope).toContain('"prNumber":875');
            expect(envelope).toContain('"hold":true');
            for (const [before, after] of [['"hold":true', '"hold":false'], ['"group":"A"', '"group":"B"'],
              ['"prNumber":875', '"prNumber":876'], [head, target.base.head]] as const) {
              message.text = envelope.replace(before, after);
              expect((await run("accept", ["receive"])).result.ok).toBeFalse();
            }
            message.text = envelope;
            writeFileSync(move, "");
            expect((await run("accept", ["receive"])).result).toMatchObject({ ok: true, value: { kind: "witnessed" } });
            expect((await sent).result.ok).toBeFalse();
            const unconfirmed = pending();
            expect(unconfirmed.ok && unconfirmed.value[0]?.observed).toBeUndefined();
            rmSync(move);
            turns[1]!.id = "substitute";
            expect((await launch("reconcile")).result.ok).toBeFalse();
            turns[1]!.id = "reply";
            const observed = await launch("reconcile");
            expect(observed.result).toMatchObject({ ok: true, value: { kind: "observed",
              target: { mode: "babysit", group: "A", prNumber: 875, commit: head, hold: true, cwd: target.path } } });
            expect(pending()).toMatchObject({ ok: true, value: [{ observed: { ref: { id: fresh.id }, firstTurn: "first" } }] });
            expect((await run("execute")).result.ok).toBeFalse();
            expect(starts).toHaveLength(1);
            expect(readdirSync(state).some(file => file.startsWith("entry-"))).toBeFalse();
            expect(repo.git("ls-remote", "--refs", "origin")).toBe(refs);
            await heldStatusFlow({ home, project, linked, first, turns: fresh.turns, skill, pr,
              async read(receiver, args) {
                const result = await commandResult(receiver, true, [join(tool, "runtime/codex/held-controller.ts"), ...args]);
                expect(result.error).toBe("");
                return JSON.parse(result.out);
              },
            });
            expect(starts).toHaveLength(1);
            return;
          }
          if (flow === "claude-lab" && lab) {
            await isolatedClaudeLaunch({ home, bin, tool, sessionId, qa, lab, command, project, original, turns, target, repo });
            expect(starts).toBeEmpty();
            return;
          }
          if (lab && pause) lab.mark();
          else if (lab) {
            expect((await run("launch", command)).result.ok).toBeFalse();
            lab.mark();
            expect((await run("launch", ["receive"])).result.ok).toBeFalse();
            expect((await run("accept", command)).result.ok).toBeFalse();
            expect((await run("accept", ["execute", "alpha", "1"])).result.ok).toBeFalse();
            expect((await run("managed", ["handoff", "alpha", "1"])).result.ok).toBeFalse();
            expect((await run("launch", [...command, "--host", "claude"])).result.ok).toBeFalse();
            expect((await run("launch", [...command, "--confirmed"])).result.ok).toBeFalse();
            expect(lab.catalog.methods.size).toBe(0);
          }
          if (lose) {
            const claim = claimDocument({ spec: "alpha", phase: "1", workspace: target.path, branch: target.branch,
              ref: { source: LOCAL_CODEX, id: sessionId } });
            repo.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(claim.record));
            expect((await invoke()).result.ok).toBeFalse();
            rmSync(join(state, "claims/alpha#1.json"));
            expect(pending()).toEqual({ ok: true, value: [] });
          }
          const preview = progress ? await run("launch", command) : await invoke();
          if (!preview.result.ok) throw Error(preview.result.reason);
          if (preview.result.value.kind !== "question") throw Error("missing question");
          const text = preview.result.value.finalAnswer;
          if (!override) expect(text).toContain("claim this phase on origin");
          expect(text).toContain(head);
          expect(text).toContain(target.path);
          expect(text).toContain(override ? "claude" : "codex");
          expect(preview.calls).toBeEmpty();
          expect(started).toBeEmpty();
          original.status = "completed";
          const question = { id: "question", type: "agentMessage", phase: "final_answer", text };
          original.items.push(question);
          const answer = { type: "text", text: "Yes, launch" };
          turns.push({ id: "reply", status: "inProgress", items: [{ id: "answer", type: "userMessage", content: [answer] }] });
          if (override) {
            answer.text = "Yes";
            expect((await invoke("reply")).result.ok).toBeFalse();
            expect(pending()).toEqual({ ok: true, value: [] });
            answer.text = "Yes, launch";
            if (lose) {
              loaded.push(fresh.id);
              fresh.status = busy;
              const occupied = await invoke("reply");
              expect(occupied.result.ok).toBeFalse();
              expect(occupied.calls).toBeEmpty();
              expect(pending()).toEqual({ ok: true, value: [] });
              loaded.pop();
              fresh.status = { type: "idle" };
            }
          }
          if (progress) {
            const confirmation = run("launch", ["reply", ...command]);
            const delivered = await Promise.race([sentTurn.promise.then(() => true), confirmation.then(() => false)]);
            if (!delivered) throw Error("delivery failed before first turn: " + JSON.stringify((await confirmation).result));
            const [controller, receiver] = await Promise.all([confirmation, run("accept", ["receive"])]);
            expect(controller.result).toMatchObject({ ok: true, value: { kind: "observed", target: { cwd: target.path, commit: head } } });
            expect(receiver.result).toMatchObject({ ok: true, value: { kind: "working", spec: "alpha", phase: "1" } });
            expect(starts).toEqual([{ cwd: target.path }]);
            expect(fresh.turns).toHaveLength(1);
            expect(pending()).toMatchObject({ ok: true, value: [{ observed: { ref: { id: fresh.id }, firstTurn: "first" } }] });
            const held = repo.git("ls-remote", "--refs", "origin");
            expect((await run("accept", ["receive"])).result.ok).toBeFalse();
            expect((await run("launch", ["reply", ...command])).result.ok).toBeFalse();
            expect(repo.git("ls-remote", "--refs", "origin")).toBe(held);
            expect(started).toEqual([target.path]);
            await receiverProgress(repo, linked, caller, fresh, skill, async (argv, approved) => {
              if (!lab || !approved || pause === "idle") return (await run("managed", argv)).result;
              const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
              const ref = "refs/spec-claims/alpha/1";
              const claim = remote("rev-parse", ref);
              const board = remote("rev-parse", RECORD_REF);
              const stopped = await commandResult(true, true, [
                join(tool, "tests/installed-launch-proof.ts"), ...lab.setup, "--stop-after-acceptance", ...argv,
              ]);
              expect(stopped.code, stopped.out + stopped.error).toBe(86);
              const published = remote("rev-parse", "main");
              expect(remote("rev-parse", target.branch)).toBe(linked.git("rev-parse", "HEAD"));
              expect(remote("rev-parse", ref)).toBe(claim);
              expect(remote("rev-parse", RECORD_REF)).toBe(board);
              const entry = readdirSync(state).find(path => /^entry-[a-f0-9]{64}\.json$/.test(path));
              if (!entry) throw Error("missing entry");
              const path = join(state, entry);
              const original = readFileSync(path, "utf8");
              expect(original).toContain(floor.generation);
              writeFileSync(path, original.replace(floor.generation, crypto.randomUUID()));
              expect((await run("managed", argv)).result.ok).toBeFalse();
              expect(remote("rev-parse", ref)).toBe(claim);
              expect(remote("rev-parse", RECORD_REF)).toBe(board);
              writeFileSync(path, original);
              const closed = await run("managed", argv);
              expect(remote("rev-parse", "main")).toBe(published);
              return closed.result;
            }, pause, () => {
              expect(loaded).toEqual([sessionId, fresh.id]);
              loaded.shift();
            });
            expect(started).toEqual([target.path]);
            if (pause) {
              const note = "docs/specs/alpha/in-flight/phase-1.md";
              expect(linked.git("rev-parse", "HEAD^")).toBe(head);
              expect(linked.git("diff", "--name-only", head, "HEAD")).toBe(note);
              expect(repo.git("--git-dir", repo.origin, "diff", "--name-only", head, "main")).toBe(note);
              expect(linked.git("status", "--porcelain")).toBe("");
            }
            if (lab) expect([...lab.catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
            return;
          }
          const sent = await invoke("reply");
          expect(sent.result).toMatchObject({ ok: false, status: "pending", acknowledged: !lose });
          expect(pending()).toMatchObject({ ok: true, value: [{ target: { commit: head, cwd: target.path } }] });
          if (override) {
            expect(started).toBeEmpty();
            const records = pending();
            if (!records.ok || !records.value[0]) throw Error("missing Claude reservation");
            const { id } = records.value[0];
            const reservation = interactiveFile(state, target.branch);
            const original = readFileSync(reservation, "utf8");
            expect(sent.calls).toEqual([["tmux", "new-window", "-d", "-n", "alpha execute 1", "-c", target.path,
              "claude --session-id " + id + " -n 'alpha execute 1' '/spec-driven:spec execute alpha 1'"]]);
            expect((await invoke("reconcile")).result).toMatchObject({ ok: false, status: "pending" });
            if (lose) {
              const retry = await invoke("reply");
              expect(retry.result.ok).toBeFalse();
              expect(retry.calls).toBeEmpty();
              expect(readFileSync(reservation, "utf8")).toBe(original);
            }
            const before = repo.git("ls-remote", "--refs", "origin");
            await verifyClaudeWitness(home, target.path, id, answer, async () => {
              const observed = await invoke("reconcile");
              expect(observed.calls).toBeEmpty();
              return observed.result;
            }, async () => {
              fresh.cwd = target.path;
              loaded.push(fresh.id);
              expect((await invoke("reconcile")).result.ok).toBeFalse();
              loaded.pop();
              if (lose) {
                const marker = join(linked.git("rev-parse", "--absolute-git-dir"), "MERGE_HEAD");
                writeFileSync(marker, target.base.head + "\n");
                expect(linked.git("status", "--porcelain")).toBe("");
                const stale = await invoke("reconcile");
                expect(stale.result).toMatchObject({ ok: false, status: "pending" });
                expect(stale.calls).toBeEmpty();
                expect(readFileSync(marker, "utf8")).toBe(target.base.head + "\n");
                expect(readFileSync(reservation, "utf8")).toBe(original);
                expect((await invoke("reply")).calls).toBeEmpty();
                rmSync(marker);
              }
            });
            expect(repo.git("ls-remote", "--refs", "origin")).toBe(before);
            expect(pending()).toMatchObject({ ok: true, value: [{ id, observed: { ref: { id, source: CLAUDE_CODE_SOURCE } } }] });
            expect(readdirSync(state).some(name => name.startsWith("entry-"))).toBeFalse();
            expect((await invoke("reply")).calls).toBeEmpty();
            return;
          }
          expect(sent.calls).toBeEmpty();
          expect((await invoke("reply")).result.ok).toBeFalse();
          const refs = () => repo.git("ls-remote", "--refs", "origin");
          const before = refs();
          expect((await run("execute")).result.ok).toBeFalse();
          expect((await run("receive")).result.ok).toBeTrue();
          expect((await run("execute")).result.ok).toBeFalse();
          const checked = await invoke("reconcile");
          expect(checked.result).toMatchObject({ ok: true, value: { kind: "observed", target: { commit: head, cwd: target.path } } });
          expect(pending()).toMatchObject({ ok: true, value: [{ observed: { ref: { id: fresh.id }, firstTurn: "first" } }] });
          expect(started).toEqual([target.path]);
          expect(fresh.turns).toHaveLength(1);
          expect((await run("direct")).result.ok).toBeFalse();
          expect(refs()).toBe(before);
          if (!lose) {
            const first = fresh.turns[0]!;
            const item = first.items[0];
            if (!isRecord(item) || !Array.isArray(item.content) || !isRecord(item.content[0])) throw Error("missing delivered request");
            const message = item.content[0];
            const envelope = message.text;
            const approvalName = readdirSync(join(project, ".git")).find(name => name.startsWith("spec-driven-interactive-execute-"));
            if (!approvalName) throw Error("missing controller approval");
            const approval = join(project, ".git", approvalName);
            const refused = async () => {
              expect((await run("execute")).result).toMatchObject({ ok: false, status: "pending" });
              expect(refs()).toBe(before);
            };
            renameSync(approval, approval + ".missing");
            await refused();
            renameSync(approval + ".missing", approval);
            message.text = "execute alpha 1";
            await refused();
            for (const mode of ["execute", "resume"]) {
              message.text = mode + " alpha";
              expect((await run("managed", [mode, "alpha"])).result.ok).toBeFalse();
              expect(refs()).toBe(before);
              expect(readdirSync(state).some(name => name.startsWith("entry-"))).toBeFalse();
            }
            message.text = envelope;
            item.id = "pasted";
            await refused();
            item.id = "first-user";
            first.id = "another-turn";
            await refused();
            first.id = "first";
            answer.text = "Wait";
            await refused();
            answer.text = "Yes, launch";
            question.text = text.replace("alpha", "other");
            await refused();
            question.text = text;
            request.text = "launch execute other 1";
            await refused();
            request.text = command.join(" ");
            const started = await run("execute");
            expect(started.result).toMatchObject({ ok: true, value: { kind: "working", spec: "alpha", phase: "1" } });
            expect(started.result).not.toHaveProperty("value.receipt");
            expect(refs()).toContain("refs/spec-claims/alpha/1");
            const claim = parseJson(readFileSync(join(state, "claims/alpha#1.json"), "utf8"));
            expect(claim).toMatchObject({ ref: { id: fresh.id, source: LOCAL_CODEX }, branch: target.branch, workspace: target.path });
            const claimed = refs();
            expect((await run("execute")).result.ok).toBeFalse();
            expect(refs()).toBe(claimed);
          }
        });
      } finally { lab?.catalog.stop(); tree.cleanup(); }
    }
    test("a missing reply and busy tree cannot duplicate a Codex launch", () => scenario(false, true), 180_000);
    test("a lost Claude terminal reply protects the original launch until its checkout is stable", () =>
      scenario(true, true), 220_000);
    test("normal acknowledgement needs independent proof before the receiver can execute", () => scenario(false, false), 260_000);
    test("the witnessed receiver updates and hands off while its launcher becomes idle", () => scenario(false, false, "progress"), 500_000);
    test("marked isolated launch catalogs keep the live sender, receiver and handoff gates",
      () => scenario(false, false, "isolated"), 500_000);
    test("marked Claude terminal trial verifies only one SDK delivery without claiming",
      () => scenario(true, false, "claude-lab"), 180_000);
    test.each(["notLoaded", "idle"] as const)("a clean receiver pauses after launch when the launcher is %s",
      state => scenario(false, false, state), 500_000);
    test("explicit Claude override remains pending after terminal acknowledgement until the active receiver is witnessed",
      () => scenario(true, false), 180_000);
    test("private held PR launch verifies delivery under a fresh lease without execution", () =>
      scenario(false, false, "held"), 240_000);
    test("private held PR launch keeps the Claude override pending until the exact witness and scopes later status", () =>
      scenario(true, false, "held"), 220_000);
  });
}
