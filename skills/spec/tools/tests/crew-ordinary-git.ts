import { DEAD_END, repairsRunningPlan } from "./crew-dead-end-git";
import { bootstrapStops } from "./crew-bootstrap";
import { closesWithoutFolder, checkProgress, incidentHistory, priorProgress, retainedClaim } from "./crew-incident";
import { refusesClosedWorker } from "./crew-closed-worker";
import { nativeThread } from "./codex-fixture";
import { checkPrediction, parallelTick } from "./crew-prediction";
import { duringReservation } from "./crew-pickup-hold";
import { expect, test } from "bun:test";
import { existsSync, readFileSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { mixedHistory } from "./crew-mixed-history";
import { gitAt } from "../core/git";
import { SETTINGS_FILE } from "../playbook/settings";
import { phaseDocPath, prDocPath } from "../plan/kinds";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate } from "../runtime/codex/candidate";
import { assignedPackage, joinedSocket, selectWorker, rotateWorker, refusedContext, heldPullRequest } from "./crew-joined-socket";
import type { TestRepo } from "./git-repo";
import { installedCommand } from "./installed-commands";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles } from "./tree";
import { specFiles } from "./join-fixtures";
import { unwrap } from "./crew-tick-fixture";
export function ordinaryChecks(create: (prefix: string) => TestRepo, isolatedRunner: Runner) {
  test.each([["serial", false], ["parallel", true]] as const)("ordinary crew creates the spec and lane, %s", async (_, parallel) => {
    const repo = create("ordinary-");
    const selected = unwrap(inspectCandidate(realpathSync(join(import.meta.dir, "../../../.."))));
    const home = realpathSync(repo.root);
    const cwd = realpathSync(repo.dir);
    const socket = joinedSocket(home, cwd, selected);
    const bin = join(home, "bin");
    try {
      const phases = [
        phaseDoc({ pr: "A", needs: parallel ? [] : ["0"] }),
        phaseDoc({ id: "2", pr: parallel ? "B" : "A", needs: parallel ? [] : ["1"], sameFilesAs: parallel ? [] : ["1"] }),
      ];
      if (!parallel) {
        phases.unshift(phaseDoc({ id: "0", code: false, tasks: [task({ id: "0.1", done: true })],
          handoff: { note: "Start with value.js", by: "earlier", at: "2026-11-10T00:00:00Z" } }));
        repo.git("branch", "feat/alpha");
        repo.git("push", "-q", "origin", "feat/alpha");
      }
      joinedFiles(repo, phases);
      if (parallel) {
        const plan = specFiles([{ id: "1", edges: "pr: A", tasks: ["First"] }, { id: "2", edges: "pr: B", tasks: ["Second"] }, ...DEAD_END]);
        for (const [file, text] of plan) repo.write("docs/specs/alpha/" + file, text);
      }
      repo.write("docs/specs/alpha/design.md", "## Goal\nCollect once.");
      repo.write("docs/specs/alpha/technical.md", "## Rules\nKeep every row.");
      repo.write("docs/specs/alpha/reviews/review.md", "# Reviewed\n");
      repo.write("src/lib/value.js", "export const value = 0;\n");
      repo.write("docs/specs/_playbook/gates.md", "## after-merge-main\n- [ ] Check merged work\n## per-commit\n- [ ] Run project tests\n");
      repo.write("package.json", '{"private":true}\n');
      repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
      repo.commitAll("project");
      repo.git("push", "-q", "origin", "main");
      const base = repo.git("rev-parse", "HEAD");
      const prior = repo.git("rev-parse", "HEAD^");
      const destination = parallel ? "feat/alpha" : "crew/alpha-" + base.slice(0, 12);
      const port = gitRecordPort(gitAt(cwd, isolatedRunner))!;
      if (!parallel) priorProgress(phases[1]!, base);
      const docs = { [META_PATH]: { layout: RECORD_LAYOUT },
        [prDocPath("alpha", "A")]: notOpenedPrDoc("alpha", "A"),
        ...joinedDocs("alpha", phases, { owner: "spec-tests", status: "active", layout: RECORD_LAYOUT }) };
      if (!parallel) {
        const tip = unwrap(port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) =>
          ({ path, text: serializeDoc(doc) })), "Reviewed spec"));
        expect(port.push(tip, { kind: "absent" }).kind).toBe("pushed");
      }
      mkdirSync(bin);
      installedCommand(bin, "codex", socket.daemon);
      writeFileSync(join(bin, "gh"), '#!/bin/sh\n[ "$1 $2" = "pr list" ] || { echo "no pull requests found" >&2; exit 1; }\necho "[]"\n', { mode: 0o755 });
      writeFileSync(join(bin, "claude"), '#!/bin/sh\necho "$@" >> "$HOME/claude-called"\nexit 98\n', { mode: 0o755 });
      socket.hooks.native = method => method === "initialize" ? { codexHome: join(home, ".codex") } : undefined;
      async function invoke(dir: string, id: string, request: string, args: string[]) {
        const assets = id === "controller" ? selected : assignedPackage(socket.state.input, selected, request);
        const child = Bun.spawn([process.execPath, join(assets.root, "skills/spec/tools/codex.ts"),
          "--revision", assets.revision, "--skill", join(assets.root, "skills/spec/SKILL.md"), "--request", request,
          "--", ...args], { cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 30000,
          env: { PATH: bin + ":" + process.env.PATH, HOME: home, CODEX_THREAD_ID: id, TMPDIR: home,
            GIT_AUTHOR_NAME: "spec-tests", GIT_COMMITTER_NAME: "spec-tests", GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_EMAIL: "spec@example.com", GIT_COMMITTER_EMAIL: "spec@example.com" } });
        const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        if (code) throw Error(out + err);
        return out;
      }
      const history = parallel ? mixedHistory(cwd, home) : undefined;
      const controller = (action: string) => invoke(cwd, "controller", "oversee-crew alpha", ["crew", action, "--spec", "alpha"]);
      expect(await invoke(cwd, "controller", "oversee-crew alpha", [])).toContain("Overseer: this session");
      expect(await controller("start")).toContain("Spec branch: " + destination + " cut from main");
      if (parallel) {
        expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/alpha/progress.md")).toContain("On the board");
      } else {
        let awaitingInput = true;
        socket.hooks.native = method => {
          if (method === "initialize") return { codexHome: join(home, ".codex") };
          if (method === "thread/items/list" && awaitingInput) {
            awaitingInput = false;
            return { data: [], nextCursor: null };
          }
        };
      }
      if (!parallel) socket.state.workerId = "refused";
      await checkPrediction(cwd, home, repo.git, socket.frames, invoke, parallel);
      const started = parallel ? await parallelTick(cwd, home, socket, controller) : await controller("tick");
      expect(started).toContain("Plan changed since this session loaded it");
      if (parallel) {
        expect(started).toContain("2 launched");
        expect(socket.frames).toHaveLength(2);
        if (socket.state.workerId !== "second") selectWorker(socket, "second");
        expect(new Set([socket.previous.get("worker")?.worker, socket.state.worker]).size).toBe(2);
        expect(repo.git("branch", "--list", "feat/alpha-pr-*")).toContain("feat/alpha-pr-b");
        socket.hooks.native = method => {
          if (method === "initialize") return { codexHome: join(home, ".codex") };
          if (method === "thread/loaded/list") return { data: ["controller", "worker", "second"], nextCursor: null };
        };
        expect(socket.previous.get("worker")!.name).toBe("alpha execute 1");
        expect(socket.state.name).toBe("alpha execute 2");
        selectWorker(socket, "worker");
        socket.hooks.outside = new Map([["foreign", nativeThread("foreign", "/another/repo")]]);
      } else {
        expect(started).toContain("Launched: background codex-refused");
        await refusedContext(socket.state, isolatedRunner);
        await bootstrapStops(socket, cwd, invoke);
        socket.hooks.native = method => {
          if (method === "initialize") return { codexHome: join(home, ".codex") };
          if (method === "thread/start") rotateWorker(socket, "worker");
        };
        expect(await controller("tick")).toContain("No progress: alpha execute 1");
        expect(await invoke(cwd, "controller", "oversee-crew alpha", ["crew", "launch", "execute", "alpha", "1", "--note", "Use the current package"]))
          .toContain("Launched: background codex-worker");
      }
      const note = join(home, "note.md");
      const published = (id: string) => repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":" + phaseDocPath("alpha", id));
      const lane = socket.state.worker;
      expect(lane).toEndWith("/alpha-pr-a");
      expect(repo.git("-C", lane, "branch", "--show-current")).toBe("feat/alpha-pr-a");
      const worker = (...args: string[]) => invoke(lane, "worker", "execute alpha 1", args);
      const hold = parallel ? await duringReservation(join(cwd, ".git"), isolatedRunner) : undefined;
      try {
        socket.historyReads.length = 0;
        const opening = await worker();
        expect(opening).toContain(parallel ? "Phase 1" : "Start with value.js");
        expect(opening).toMatch(/^Saved result: .*Verified placement and enrollment/s);
        if (!parallel) socket.state.resumed = true;
        expect(await worker("claim", "take", "alpha", "1")).toContain("claim: took");
        expect(new Set(socket.historyReads)).toEqual(new Set(["worker"]));
      } finally { await hold?.(); }
      if (parallel) {
        expect(JSON.parse(readFileSync(join(cwd, ".git/spec-board/claims/alpha#1.json"), "utf8")))
          .toMatchObject({ sessionId: "codex-worker", workspace: lane });
        selectWorker(socket, "second");
      } else {
        await worker("merge-back", "alpha");
        writeFileSync(join(lane, "src/lib/value.js"), "export const value = 1;\n");
        writeFileSync(join(lane, "src/lib/check.js"), "export const check = true;\n");
        repo.git("-C", lane, "add", "src");
        repo.git("-C", lane, "commit", "-qm", "[handoff] alpha: value");
        const head = repo.git("-C", lane, "rev-parse", "HEAD");
        const tick = await worker("phase", "tick", "alpha", "1", "1.1", "--evidence", head);
        expect(tick).not.toContain("refused");
        writeFileSync(note, "Value implemented");
        const saved = await worker("phase", "note", "alpha", "1", "--file", note);
        expect(published("1"), saved).toContain("Value implemented");
        checkProgress(published("1"));
        await retainedClaim(cwd, isolatedRunner, "worker", false);
        await refusesClosedWorker(cwd, worker);
        await worker("merge-back", "alpha", "--push");
        const preserved = (await retainedClaim(cwd, isolatedRunner, "worker", true))!;
        expect(repo.git("rev-parse", "origin/" + destination)).toBe(head);
        expect(await worker()).toContain("Use normal placement and join");
        expect(await worker("join", "alpha", "--tidy")).not.toContain("refused");
        await worker("session", "end");
        expect(await worker("trees", "prune", "--auto")).toContain("Pruned");
        socket.state.status = "completed";
        socket.state.report = "All work finished";
        socket.state.actions = incidentHistory();
        socket.state.unloaded = true;
        socket.hooks.native = method => {
          if (method === "initialize") return { codexHome: join(home, ".codex") };
          if (method === "thread/start" && socket.state.workerId === "worker") rotateWorker(socket, "second");
        };
        expect(await invoke(cwd, "controller", "oversee-crew alpha", ["crew", "wait", "codex-worker", "--timeout", "1s"]))
          .toContain("codex-worker alpha execute 1 · not running (last turn finished)");
        expect(await controller("tick")).toContain("1 closed out");
        preserved();
        expect(socket.frames).toHaveLength(5);
        expect(socket.state.worker).toBe(lane);
        expect(socket.previous.get("worker")?.archived).toBeFalse();
      }
      const secondLane = socket.state.worker;
      const second = (...args: string[]) => invoke(secondLane, "second", "execute alpha 2", args);
      expect(await second("claim", "take", "alpha", "2")).toContain("claim: took");
      if (parallel) {
        expect(JSON.parse(readFileSync(join(cwd, ".git/spec-board/claims/alpha#2.json"), "utf8")))
          .toMatchObject({ sessionId: "codex-second", workspace: secondLane });
        expect(await controller("tick")).toContain("0 launched");
        expect(socket.frames).toHaveLength(2);
        for (const [path, bytes] of history!.preserved) expect(readFileSync(path, "utf8")).toBe(bytes);
        expect(existsSync(history!.deadClaim)).toBeFalse();
        await repairsRunningPlan({ cwd, home, socket, published, oversee: (...args) => invoke(cwd, "controller", "oversee-crew alpha", args) });
        // It starts no Claude worker. It only stops the ones that ended and that nobody oversees.
        expect(readFileSync(join(home, "claude-called"), "utf8")).toBe(history!.endedJobs.map(id => "stop " + id + "\nrm " + id + "\n").join(""));
        return;
      }
      await second("merge-back", "alpha");
      writeFileSync(join(lane, "src/lib/value.js"), "export const value = 2;\n");
      repo.git("-C", lane, "commit", "-qam", "[handoff] alpha: second");
      const secondHead = repo.git("-C", lane, "rev-parse", "HEAD");
      expect(await second("phase", "tick", "alpha", "2", "2.1", "--evidence", secondHead)).not.toContain("refused");
      writeFileSync(note, "Updated value");
      await second("phase", "note", "alpha", "2", "--file", note);
      expect(published("2")).toContain("Updated value");
      await second("merge-back", "alpha", "--push");
      expect(repo.git("rev-parse", "origin/" + destination)).toBe(secondHead);
      await second("claim", "release", "alpha", "2");
      socket.state.status = "completed";
      socket.state.report = "";
      await closesWithoutFolder(repo, cwd, lane, secondHead, invoke);
      expect(await controller("tick")).toContain("PR moment: alpha final PR");
      expect(socket.frames).toHaveLength(5);
      expect(socket.calls).not.toContain("thread/archive");
      rotateWorker(socket, "sitter");
      expect(await invoke(cwd, "controller", "oversee-crew alpha", ["crew", "launch", "babysit", "alpha", "default", "hold"])).toContain("Launched: background codex-sitter");
      expect(socket.state.input?.[0].text).toContain("babysit alpha default hold");
      expect(repo.git("-C", socket.state.worker, "branch", "--show-current")).toBe(destination);
      const babysit = (...args: string[]) => invoke(socket.state.worker, "sitter", "babysit alpha default hold", args);
      expect(await babysit("claim", "take", "alpha", "pr-default")).toContain("claim: took");
      writeFileSync(join(bin, "gh"), `#!/bin/sh
case "$1 $2" in
  "pr list") if [ -f "$HOME/held" ]; then cat "$HOME/held"; else echo "[]"; fi ;;
  "pr view") echo "no pull requests found" >&2; exit 1 ;;
  "pr create") [ "$3 $4 $5 $6" = "--base main --head ${destination}" ] || exit 2
    echo "https://github.com/example/project/pull/123" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
      expect(await babysit("pr", "open", "alpha", "default")).toContain("PR: #123 opened ready");
      expect(repo.git("--git-dir", repo.origin, "rev-parse", destination)).toBe(secondHead);
      expect(repo.git("rev-parse", "feat/alpha")).toBe(prior);
      expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat/alpha")).toBe(prior);
      // It ends without releasing its claim. The tick that closes it clears both copies.
      socket.state.status = "completed";
      socket.state.report = "PR #123 held for review";
      const claims = () => repo.git("ls-remote", "origin", "refs/spec-claims/alpha/*");
      expect(claims()).toContain("pr-default");
      expect(await controller("tick")).toContain("1 closed out");
      expect(claims()).toBe("");
      expect(existsSync(join(cwd, ".git/spec-board/claims/alpha#pr-default.json"))).toBeFalse();
      writeFileSync(join(home, "held"), heldPullRequest(destination, secondHead));
      expect(await controller("tick")).toContain("Finished: alpha");
      expect(repo.git("rev-parse", "HEAD")).toBe(base);
      expect(existsSync(join(home, "claude-called"))).toBeFalse();
    } finally { socket.stop(); repo.cleanup(); }
  }, 180000);
}
