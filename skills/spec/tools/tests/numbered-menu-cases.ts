import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import type { numberedApproval } from "../launch/numbered-approval";
import type { readNumberedPeer } from "../launch/numbered-peer";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { runInteractiveController } from "../runtime/codex/interactive-controller";
import type { runManagedRequest } from "../runtime/codex/managed-request";
import { sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { verifyClaudeWitness } from "./interactive-claude-witness";
import { fixture } from "./managed-entry";
import { checkNumberedPair } from "./numbered-pair-cases";
import { checkReceiverRestart } from "./numbered-recovery-cases";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

type Turn = { id: string; status: string; items: unknown[] };
type Reply = Awaited<ReturnType<typeof runManagedRequest | typeof runInteractiveController>>;

export function numberedMenuCases(create: (prefix: string) => TestRepo, runner: Runner) {
  async function scenario(host: "default" | "claude" | "unavailable" | "pause after unload" | "preview-codex" | "preview-claude" | "pair") {
    const override = host === "claude" || host === "preview-claude";
    const multiple = host === "preview-codex" || host === "preview-claude" || host === "pair";
    const pause = host === "pause after unload";
    const repo = create("next-launch-");
    const tree = createTree("nm-");
    try {
      const home = realpathSync(tree.root);
      const root = join(home, "codex-package");
      copyCandidateFiles(root);
      const assets = inspectCandidate(root);
      if (!assets.ok) throw Error(assets.reason);
      const { revision, version } = assets.value;
      const specs = ["beta", "gamma"];
      if (multiple) {
        repo.write("docs/specs/foundation/CLAUDE.md", "---\nstatus: done\n---\n");
        repo.write("docs/specs/foundation/progress.md", "- [x] Phase 1 — Setup (phases/phase-1.md)\n");
        repo.write("docs/specs/foundation/phases/phase-1.md", "# Setup\n\n## Deliverables\n- [x] ready\n");
      }
      for (const spec of specs) {
        const dir = "docs/specs/" + spec + "/";
        repo.write(dir + "CLAUDE.md", "---\nstatus: active\n---\n");
        repo.write(dir + "reviews/first.md", "reviewed\n");
        repo.write(dir + "progress.md", "- [ ] Phase 1 — " + spec + " (phases/phase-1.md)\n"
          + (pause ? "- [ ] Phase 2 — Dependent (phases/phase-2.md)\n" : ""));
        repo.write(dir + "phases/phase-1.md", (multiple ? '---\nneeds: ["foundation#1"]\n---\n' : "")
          + "# Phase 1\n\n## Deliverables\n- [ ] item\n");
        if (pause) {
          repo.write(dir + "in-flight/phase-1.md", "Resume the assigned work.\n");
          repo.write(dir + "phases/phase-2.md", "---\nneeds: [1]\n---\n# Phase 2\n\n## Deliverables\n- [ ] later\n");
        }
      }
      const { generation } = fixture(repo, pause ? "main" : "branch", "# Phase 1\n\n## Deliverables\n- [ ] work\n");
      repo.git("switch", "-q", "main");
      const paths = new Map<string, string>();
      const workspace = join(realpathSync(repo.root), "trees");
      repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + JSON.stringify(workspace) + "\n---\n");
      for (const spec of specs) {
        const linked = repo.addWorktree("trees/assigned-" + spec, "feat/" + spec);
        if (pause) {
          linked.write("src/" + spec, "assigned");
          linked.commitAll("assigned tree");
        }
        linked.git("push", "-q", "origin", "feat/" + spec);
        paths.set(spec, realpathSync(linked.dir));
      }
      repo.git("switch", "-q", "feat/alpha");
      const origin = claimOriginKey(gitAt(repo.dir, runner));
      if (!origin.ok || !origin.value) throw Error("no origin");
      const installations = [
        { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
        { source: LOCAL_CODEX, candidate: { root, version, revision } },
      ];
      repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
      await checkInstalledRestart(repo, home, assets.value, async ({ cwd, sessionId, bin, replies }) => {
        writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
        const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
        const turns: Turn[] = [];
        const busy: { type: string; activeFlags?: string[] } = { type: "active", activeFlags: [] };
        const caller = { ...nativeThread(sessionId, cwd).thread, status: busy, threadSource: null, ephemeral: false, turns };
        const receiverTurns: Turn[] = [];
        const fresh = { ...nativeThread("fresh", cwd).thread, threadSource: null, ephemeral: false, name: "", turns: receiverTurns };
        const loaded = [sessionId];
        const starts: string[] = [];
        const delivery = Promise.withResolvers<void>();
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
        replies["thread/start"] = (raw: { cwd: string }) => {
          starts.push(raw.cwd);
          fresh.cwd = raw.cwd;
          loaded.push(fresh.id);
          return { cwd: raw.cwd, thread: fresh };
        };
        replies["thread/name/set"] = ({ name }: { name: string }) => { fresh.name = name; return {}; };
        replies["turn/start"] = ({ input }: { input: unknown[] }) => {
          fresh.status = busy;
          fresh.turns.push({ id: "first", status: "inProgress", items: [{ type: "userMessage", id: "input", content: input }] });
          delivery.resolve();
          return { turn: { id: "first", status: "inProgress" } };
        };
        function start(text: string, final?: string, turns = caller.turns) {
          const prior = turns.at(-1);
          if (prior) prior.status = "completed";
          const id = String(turns.length + 1);
          const response = { type: "agentMessage", phase: "final_answer", id: "final-" + id, text: final };
          if (final) prior?.items.push(response);
          const input = { type: "text", text };
          turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: "user-" + id, content: final ? [input] : [input, skill] }] });
          return { input, response };
        }
        const terminal: string[][] = [];
        type Tool = "managed-request" | "interactive-controller";
        const run = (tool: Tool, ...args: string[]) => invoke(args[0] === "receive", tool, ...args);
        const tools = join(root, "skills/spec/tools");
        async function execute(receive: boolean, stub: boolean, ...args: string[]) {
          const child = Bun.spawn([process.execPath, ...args], {
            cwd: receive ? fresh.cwd : cwd, stdout: "pipe", stderr: "pipe", timeout: 210_000,
            env: { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: receive ? fresh.id : sessionId,
              GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", TMUX: stub ? "fixture" : "",
              GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "test@example.com",
              GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "test@example.com" },
          });
          const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
          return { out, err, code };
        }
        async function peer(...args: string[]): ReturnType<typeof readNumberedPeer> {
          const child = await execute(false, false, join(tools, "tests/numbered-peer-child.ts"), ...args);
          expect(child.code, child.err).toBe(0);
          return JSON.parse(child.out);
        }
        async function invoke(receive: boolean, tool: Tool, ...args: string[]): Promise<Reply> {
          const stub = override && args.includes("next");
          const script = stub ? [join(tools, "tests/interactive-request-child.ts"), "controller"]
            : [join(tools, tool === "interactive-controller" ? "tests/confirmed-controller-child.ts" : "runtime/codex/managed-request.ts")];
          const { out, err, code } = await execute(receive, stub, ...script, ...args);
          const { result, calls }: { result: Reply; calls: string[][] } = stub ? JSON.parse(out) : { result: JSON.parse(out), calls: [] };
          terminal.push(...calls);
          expect(code, err + out).toBe(stub || result.ok ? 0 : 1);
          return result;
        }
        const launch = (...args: string[]) => run("interactive-controller", ...args);
        start("execute alpha 1");
        const work = await run("managed-request", "execute", "alpha", "1");
        if (!work.ok) throw Error(work.reason);
        start("handoff alpha 1");
        const handoff = ["handoff", "alpha", "1"];
        const note = await run("managed-request", ...handoff, "--save-note", "Continue with the next item.\n");
        if (!note.ok) throw Error(note.reason);
        repo.commitAll("handoff");
        const proposal = await run("managed-request", ...handoff);
        if (!proposal.ok || proposal.value.kind !== "publication") throw Error("missing publication");
        const publication = start("Yes, publish and hand off", proposal.value.finalAnswer);
        if (host === "unavailable") {
          const actor = sessionKey({ source: LOCAL_CODEX, id: sessionId });
          const key = Bun.CryptoHasher.hash("sha256", JSON.stringify(actor), "hex");
          mkdirSync(join(cwd, ".git/spec-driven-next-" + key + ".json"));
        }
        const closed = await run(host === "default" ? "interactive-controller" : "managed-request", "reply", ...handoff);
        if (!closed.ok) throw Error(closed.reason);
        const published = () => repo.git("ls-remote", "--refs", "origin");
        const delivered = published();
        expect(delivered).not.toContain(claimRef("alpha", "1"));
        if (host === "unavailable") {
          expect(closed.value).toEqual({ kind: "closed", verdict: { kind: "unopened", branch: "feat/alpha", opensAfter: ["1", "2"] } });
          expect(delivered).toContain(repo.git("rev-parse", "HEAD") + "\trefs/heads/feat/alpha");
          expect((await launch("next", "2")).ok).toBeFalse();
          expect((await run("managed-request", "reply", ...handoff)).ok).toBeFalse();
          expect(published()).toBe(delivered);
          expect(starts).toBeEmpty();
          expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toEqual({ ok: true, value: [] });
          return;
        }
        if (closed.value.kind !== "closed" || !closed.value.finalAnswer)
          throw Error("missing next sessions menu " + JSON.stringify(closed.value));
        const menu = closed.value.finalAnswer;
        expect(menu).toContain("Next sessions");
        if (pause) expect(menu).not.toContain("Dependent");
        expect(await run("managed-request", "reply", ...handoff)).toMatchObject({ ok: false, status: "blocked" });
        expect(await launch("reply", ...handoff)).toMatchObject({ ok: false, status: "blocked" });
        expect(published()).toBe(delivered);
        const spec = /^2\. (\w+) /m.exec(menu)?.[1];
        if (!spec || !paths.has(spec)) throw Error(menu);
        const target = paths.get(spec)!;
        if (host === "pair") {
          const args = ["next", "2", "1", "--host", "codex"];
          async function approval(step: Parameters<typeof numberedApproval>[0]): ReturnType<typeof numberedApproval> {
            const child = await execute(false, false, join(tools, "tests/numbered-approval-child.ts"), step, ...args);
            expect(child.code, child.err).toBe(0);
            return JSON.parse(child.out);
          }
          start(args.slice(1).join(" "), menu);
          const first = await approval("prepare");
          if (!first.ok || first.value.kind !== "question") throw Error(JSON.stringify(first));
          expect(first.value.number).toBe(2);
          expect(first.value.finalAnswer).toContain(target);
          expect((await approval("prepare")).ok).toBeFalse();
          const decision = start("Yes, launch", first.value.finalAnswer);
          expect((await approval("second")).ok).toBeFalse();
          const second = await approval("first");
          if (!second.ok || second.value.kind !== "question") throw Error(JSON.stringify(second));
          expect(second.value.number).toBe(1);
          expect(second.value.finalAnswer).not.toBe(first.value.finalAnswer);
          expect((await approval("first")).ok).toBeFalse();
          expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toEqual({ ok: true, value: [] });
          const firstTurn = turns.at(-1)!;
          const secondDecision = start("yes", second.value.finalAnswer);
          expect((await approval("second")).ok).toBeFalse();
          secondDecision.input.text = "Yes, launch";
          decision.input.text = "changed approval";
          expect((await approval("second")).ok).toBeFalse();
          decision.input.text = "Yes, launch";
          const original = firstTurn.id;
          firstTurn.id = "substitute";
          expect((await approval("second")).ok).toBeFalse();
          firstTurn.id = original;
          const dirty = join(target, "keep");
          writeFileSync(dirty, "first changed");
          expect((await approval("second")).ok).toBeFalse();
          rmSync(dirty);
          const confirmed = await approval("second");
          if (!confirmed.ok || confirmed.value.kind !== "confirmed") throw Error(JSON.stringify(confirmed));
          expect(confirmed.value.dispatch).toBeFalse();
          const { proof } = confirmed.value;
          expect(proof.actor.id).toBe(sessionId);
          expect(proof.cwd).toBe(cwd);
          expect(proof.targets.map(row => row.number)).toEqual([2, 1]);
          expect(new Set(proof.decisions).size).toBe(2);
          checkNumberedPair(proof);
          expect((await approval("second")).ok).toBeFalse();
          expect((await launch(...args)).ok).toBeFalse();
          expect((await launch("reply", "next", "2")).ok).toBeFalse();
          expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toEqual({ ok: true, value: [] });
          await checkReceiverRestart({ proof, home, runner, replies, loaded, approval: decision.input, async read() {
            const child = await execute(false, false, join(tools, "tests/numbered-recovery-child.ts"), ...args);
            expect(child.code, child.err).toBe(0);
            return JSON.parse(child.out);
          } });
          expect((await approval("second")).ok).toBeFalse();
          expect(starts).toBeEmpty();
          expect(terminal).toBeEmpty();
          expect(published()).toBe(delivered);
          return;
        }
        let previous = menu;
        if (multiple) {
          const group = override ? ["next", "start", "2", "and", "1", "--host", "claude"] : ["next", "2", "1"];
          const choice = start(group.slice(1).join(" "), menu);
          expect((await launch("next", "1", "2")).ok).toBeFalse();
          expect((await launch("reply", ...group)).ok).toBeFalse();
          const conflict = join(target, "busy");
          writeFileSync(conflict, "uncommitted");
          expect((await launch(...group)).ok).toBeFalse();
          rmSync(conflict);
          const batch = await launch(...group);
          if (!batch.ok || batch.value.kind !== "preview") throw Error(JSON.stringify(batch));
          previous = batch.value.finalAnswer;
          expect(previous).toContain("No sessions started");
          expect(previous).not.toContain("Yes, launch");
          expect(previous).toContain("foundation#1");
          expect(batch.value.rows.map(row => row.number)).toEqual([2, 1]);
          expect(batch.value.rows[0]?.cwd).toBe(target);
          for (const row of batch.value.rows) {
            expect(row.host).toBe(override ? "claude" : "codex");
            expect(row.branch).toBe("feat/" + row.spec);
            expect(row.cwd).toBe(paths.get(row.spec)!);
            expect(row.head).toBe(repo.git("rev-parse", row.branch));
            expect(row.dependencies.needs).toEqual(["foundation#1"]);
          }
          expect((await launch(...group)).ok).toBeFalse();
          expect((await launch("reply", ...group)).ok).toBeFalse();
          expect(published()).toBe(delivered);
          expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toEqual({ ok: true, value: [] });
          expect(terminal).toBeEmpty();
          expect(starts).toBeEmpty();
          choice.input.text = "replaced selection";
          const selected = start("2", previous);
          expect((await launch("next", "2")).ok).toBeFalse();
          choice.input.text = group.slice(1).join(" ");
          selected.response.text = "changed preview";
          expect((await launch("next", "2")).ok).toBeFalse();
          selected.response.text = previous;
          const other = override ? "codex" : "claude";
          selected.input.text = "2 --host " + other;
          expect((await launch("next", "2", "--host", other)).ok).toBeFalse();
          selected.input.text = "2";
        }
        const next = override && !multiple ? ["next", "2", "--host", "claude"] : ["next", "2"];
        const selected = multiple ? undefined : start(next.slice(1).join(" "), menu);
        if (override) {
          if (!multiple) expect((await launch("next", "2")).ok).toBeFalse();
          const question = await launch(...next);
          if (!question.ok || question.value.kind !== "question") throw Error(JSON.stringify(question));
          expect(question.value.finalAnswer).toContain("Launch claude");
          expect(terminal).toBeEmpty();
          const answer = start("Yes, launch", question.value.finalAnswer).input;
          expect(await launch("reply", ...next)).toMatchObject({ ok: false, status: "pending", acknowledged: true });
          expect((await launch("reply", ...next)).ok).toBeFalse();
          const title = spec + " execute 1";
          const saved = pendingInteractiveLaunches(join(cwd, ".git/spec-board"));
          if (!saved.ok || !saved.value[0]) throw Error("missing Claude reservation");
          const id = saved.value[0].id;
          const common = join(cwd, ".git");
          const receipts = () => readdirSync(join(common, "spec-board"), { recursive: true }).sort();
          const prior = receipts();
          await verifyClaudeWitness(home, target, id, answer, () => launch("reconcile", ...next), async () => {
            fresh.cwd = target;
            loaded.push(fresh.id);
            expect((await launch("reconcile", ...next)).ok).toBeFalse();
            loaded.pop();
          }, { spec, phase: "1", numbered: { common } });
          expect(receipts()).toEqual(prior);
          expect(repo.git("-C", target, "status", "--porcelain")).toBe("");
          expect(repo.git("-C", target, "rev-parse", "HEAD")).toBe(saved.value[0].target.commit);
          expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toMatchObject({ ok: true, value: [{
            id, target: { spec, phase: "1", cwd: target }, observed: { ref: { id, source: CLAUDE_CODE_SOURCE } },
          }] });
          expect((await launch("reply", ...next)).ok).toBeFalse();
          expect(published()).toBe(delivered);
          expect(terminal).toEqual([["tmux", "new-window", "-d", "-n", title, "-c", target,
            "claude --session-id " + saved.value[0].id + " -n '" + title + "' '/spec-driven:spec execute " + spec + " 1'"]]);
          expect(starts).toBeEmpty();
          expect(repo.git("ls-remote", "origin")).not.toContain(claimRef(spec, "1"));
          return;
        }
        if (selected) {
          selected.response.text = "unverified";
          expect((await launch(...next)).ok).toBeFalse();
          selected.response.text = menu;
        }
        publication.response.text = "different handoff";
        expect((await launch(...next)).ok).toBeFalse();
        publication.response.text = proposal.value.finalAnswer;
        expect((await launch("next", "1")).ok).toBeFalse();
        expect((await launch(...next, "--host", "claude")).ok).toBeFalse();
        const preview = await launch(...next);
        if (!preview.ok || preview.value.kind !== "question") throw Error(JSON.stringify(preview));
        expect(preview.value.finalAnswer).toContain(target);
        expect(preview.value.finalAnswer).toContain("Launch codex");
        expect((await launch(...next)).ok).toBeFalse();
        const approve = start("yes", preview.value.finalAnswer);
        const confirm = ["reply", ...next];
        expect((await launch(...confirm)).ok).toBeFalse();
        approve.input.text = "Yes, launch";
        const choice = turns.at(-2)!;
        const original = choice.id;
        choice.id = "substitute";
        expect((await launch(...confirm)).ok).toBeFalse();
        choice.id = original;
        const changedPlan = repo.clone("changed-plan");
        const main = changedPlan.git("rev-parse", "HEAD");
        changedPlan.write("docs/specs/" + spec + "/phases/phase-1.md", "# Phase 1\n\n## Deliverables\n- [ ] different item\n");
        changedPlan.commitAll("changed tasks with identical title");
        changedPlan.git("push", "-q", "origin", "main");
        expect((await launch(...confirm)).ok).toBeFalse();
        repo.git("--git-dir", repo.origin, "update-ref", "refs/heads/main", main, changedPlan.git("rev-parse", "HEAD"));
        fresh.cwd = target;
        loaded.push(fresh.id);
        expect((await launch(...confirm)).ok).toBeFalse();
        loaded.pop();
        fresh.cwd = cwd;
        const dirty = join(target, "keep");
        writeFileSync(dirty, "work");
        expect((await launch(...confirm)).ok).toBeFalse();
        rmSync(dirty);
        expect(starts).toBeEmpty();
        expect(pendingInteractiveLaunches(join(cwd, ".git/spec-board"))).toEqual({ ok: true, value: [] });
        const sent = launch(...confirm);
        const accepted = await Promise.race([delivery.promise.then(() => true), sent.then(() => false)]);
        if (!accepted) throw Error("missing delivery " + JSON.stringify(await sent));
        const [sender, receiver] = await Promise.all([sent, launch("receive")]);
        expect(sender).toMatchObject({ ok: true, value: { kind: "observed", target: { cwd: target, spec, phase: "1" } } });
        if (multiple) {
          expect(sender).toMatchObject({ ok: true, value: { peer: { kind: "verified", number: 2 } } });
          const held = published();
          expect((await peer("next", "1")).kind).toBe("unverified");
          approve.input.text = "Yes, launch another";
          expect((await peer(...next)).kind).toBe("unverified");
          approve.input.text = "Yes, launch";
          fresh.turns[0]!.items.push({ type: "userMessage", id: "steered", content: [] });
          expect((await peer(...next)).kind).toBe("unverified");
          fresh.turns[0]!.items.pop();
          writeFileSync(dirty, "receiver work");
          expect((await peer(...next)).kind).toBe("unverified");
          rmSync(dirty);
          const mirror = claimFile(join(cwd, ".git/spec-board/claims"), spec, "1");
          const missing = join(home, "withheld-mirror");
          renameSync(mirror, missing);
          expect((await peer(...next)).kind).toBe("unverified");
          renameSync(missing, mirror);
          const status = await peer(...next);
          expect(status.kind).toBe("verified");
          expect(status.message).toContain("coordinated approval");
          expect((await launch("next", "1")).ok).toBeFalse();
          expect((await launch("reply", "next", "1")).ok).toBeFalse();
          expect(published()).toBe(held);
        } else expect(sender).not.toHaveProperty("value.peer");
        expect(receiver).toMatchObject({ ok: true, value: { kind: "working", spec, phase: "1" } });
        expect((await launch(...confirm)).ok).toBeFalse();
        expect((await launch("receive")).ok).toBeFalse();
        expect(starts).toEqual([target]);
        expect(repo.git("ls-remote", "origin")).toContain(claimRef(spec, "1"));
        if (!pause || !selected) return;
        turns.at(-1)!.status = "completed";
        caller.status = { type: "notLoaded" };
        loaded.shift();
        const registration = sessionDocPath({ source: LOCAL_CODEX, id: fresh.id });
        const board = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
        const before = board();
        const stop = ["handoff", spec, "1"];
        start(stop.join(" "), undefined, fresh.turns);
        const save = () => invoke(true, "managed-request", ...stop, "--save-note", "Paused before starting work.\n");
        selected.response.text = "another menu";
        expect((await save()).ok).toBeFalse();
        selected.response.text = menu;
        const saved = await save();
        if (!saved.ok) throw Error(saved.reason);
        expect(saved.value.kind).toBe("note-saved");
        repo.git("-C", target, "add", "docs/specs/" + spec + "/in-flight/phase-1.md");
        repo.git("-C", target, "commit", "-qm", "pause");
        const publish = await invoke(true, "managed-request", ...stop);
        if (!publish.ok || publish.value.kind !== "publication") throw Error(JSON.stringify(publish));
        start("Yes, publish and hand off", publish.value.finalAnswer, fresh.turns);
        const paused = await invoke(true, "interactive-controller", "reply", ...stop);
        // The two retained handoffs prevent a unique menu proof. The completed release still stands.
        expect(paused).toMatchObject({ ok: true, value: { kind: "closed" } });
        expect(paused).not.toHaveProperty("value.finalAnswer");
        const tip = board();
        expect(repo.git("--git-dir", repo.origin, "rev-parse", tip + "^")).toBe(before);
        expect(repo.git("--git-dir", repo.origin, "diff", "--name-status", before, tip)).toBe("D\t" + registration);
        expect(repo.git("ls-remote", "origin")).not.toContain(claimRef(spec, "1"));
        expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/" + spec + "/progress.md")).toContain("- [ ] Phase 1");
        const released = repo.git("ls-remote", "--refs", "origin");
        expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/" + spec + "/in-flight/phase-1.md"))
          .toBe("Paused before starting work.");
        start("2", menu, fresh.turns);
        start("Yes, launch", preview.value.finalAnswer, fresh.turns);
        expect((await invoke(true, "interactive-controller", ...confirm)).ok).toBeFalse();
        expect((await invoke(true, "interactive-controller", "reply", "launch", "execute", spec, "2")).ok).toBeFalse();
        loaded.unshift(sessionId);
        caller.status = busy;
        turns.at(-1)!.status = "inProgress";
        expect((await launch(...confirm)).ok).toBeFalse();
        expect(repo.git("ls-remote", "--refs", "origin")).toBe(released);
        expect(board()).toBe(tip);
        expect(starts).toEqual([target]);
      });
    } finally { tree.cleanup(); repo.cleanup(); }
  }
  test.each(["default", "claude", "pause after unload"] as const)("numbered menu binds the released actor to row two with host %s", scenario, 500_000);
  test.each(["preview-codex", "preview-claude"] as const)("numbered preview then one separately approved launch on %s", scenario, 500_000);
  test("numbered pair requires separate stable approvals before either reservation", () => scenario("pair"), 500_000);
  test("numbered menu storage failure preserves closure without replay or launch", () => scenario("unavailable"), 180_000);
}
