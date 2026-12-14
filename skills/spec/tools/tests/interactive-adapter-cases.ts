import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { timedOutAfter } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { launchInteractive, type InteractiveHost } from "../launch/interactive-adapter";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inspectCandidate } from "../runtime/codex/candidate";
import { launchCodexInteractive } from "../runtime/codex/interactive-port";
import type { CodexInteractiveLauncher } from "../runtime/codex/interactive-terminal";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import type { WorkingCopy } from "./git-repo";
import { interactivePortFixture } from "./interactive-port-fixture";
import { claudeSource, codexSource, otherCodexSource } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";

type Fixture = () => { project: string; target: ManagedTarget; alias: string; workspace: ManagedTreeDeps; linked: WorkingCopy };

function setup(fixture: Fixture, configured = false) {
  const { project, target, alias, workspace, linked } = fixture();
  const candidate = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!candidate.ok) throw Error(candidate.reason);
  const { root, revision } = candidate.value;
  workspace.sources = configured ? [codexSource, LOCAL_CODEX] : [codexSource, claudeSource];
  const coverage = workspace.sources.map(source => ({ source, state: "complete" as const }));
  const { read, refreshSessions } = workspace;
  workspace.read = async () => {
    const result = await read();
    if (result.ok) result.value.snapshot = { ...result.value.snapshot, coverage };
    return result;
  };
  workspace.refreshSessions = async () => {
    const result = await refreshSessions();
    if (result.ok) result.value.snapshot = { ...result.value.snapshot, coverage };
    return result;
  };
  const launch = (host: InteractiveHost) => {
    const source = host.source;
    const input = { args: ["resume", "alpha", "phase-1"], source, cwd: alias, root, revision, commit: target.head };
    return launchInteractive(project, input, target, { workspace, installation: { source, candidate: candidate.value }, host });
  };
  return { launch, state: join(project, ".git/spec-board"), target, linked, root, project, workspace, alias, candidate: candidate.value };
}

export function interactiveAdapterCases(fixture: Fixture) {
  describe("interactive adapter", () => {
    for (const lose of ["", "thread/start", "turn/start"]) {
      test("configured Codex port protects the reservation after " + (lose || "acknowledgement"), async () => {
        const { project, workspace, alias, candidate, state, target, root } = setup(fixture, true);
        const { endpoint, native, events, calls } = interactivePortFixture(target.path);
        events.lose = lose;
        const launch = () => launchCodexInteractive(project, {
          args: ["resume", "alpha", "phase-1"], source: LOCAL_CODEX, cwd: alias, root, revision: candidate.revision, commit: target.head,
        }, target, { workspace, installation: { source: LOCAL_CODEX, candidate }, endpoint }, native);
        const outcome = await launch();
        expect(outcome).toMatchObject(lose ? { ok: false, kind: "outcome-unknown" } : { ok: true, value: { kind: "acknowledged" } });
        expect(pendingInteractiveLaunches(state)).toMatchObject({ ok: true, value: [{ target: { cwd: target.path } }] });
        expect((await launch()).ok).toBeFalse();
        expect(events.closed).toBe(2);
        expect(calls.filter(call => call.method === "thread/start")).toEqual([{ method: "thread/start", params: { cwd: target.path } }]);
        const turns = calls.filter(call => call.method === "turn/start");
        expect(turns).toEqual(lose === "thread/start" ? [] : [{ method: "turn/start", params: {
          threadId: "fresh", input: [
            { type: "text", text: expect.stringContaining('"request":"resume alpha 1"') },
            { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") },
          ],
        } }]);
      });
    }

    test("Claude uses the assigned checkout and the selected Orca model and effort once", async () => {
      const { launch, target } = setup(fixture);
      const calls: unknown[] = [];
      const result = await launch({
        source: claudeSource,
        env: { ORCA_CLI_COMMAND: "/test/orca", TMUX: "1", SPEC_LAUNCH_MODEL: "custom[1m]", SPEC_LAUNCH_EFFORT: "HIGH" },
        runner: { run(argv, options) {
          calls.push({ argv, options });
          return { code: 0, stdout: "", stderr: "" };
        } },
      });
      expect(result).toMatchObject({ ok: true, value: { kind: "acknowledged", target: { cwd: target.path } } });
      expect(calls).toEqual([{ argv: ["/test/orca", "agent", "launch", "--agent", "claude", "--worktree", "path:" + target.path,
        "--focus", "--model", "custom[1m]", "--effort", "high", "--prompt", "/spec-driven:spec resume alpha 1"],
        options: { cwd: target.path, timeoutMs: 15_000 } }]);
    });

    test("a timeout never triggers a second terminal or a fallback command", async () => {
      const { launch, target } = setup(fixture);
      const runner = stubRunner([[["tmux"], { code: 0, stderr: timedOutAfter(15_000) }]]);
      const host = { source: claudeSource, env: { TMUX: "1", TERM_PROGRAM: "iTerm.app", SPEC_LAUNCH_MODEL: "team's model" }, runner };
      expect(await launch(host)).toMatchObject({ ok: false, kind: "outcome-unknown" });
      expect((await launch(host)).ok).toBeFalse();
      expect(runner.calls).toEqual([["tmux", "new-window", "-d", "-n", "alpha resume 1", "-c", target.path,
        "claude -n 'alpha resume 1' --model 'team'\\''s model' '/spec-driven:spec resume alpha 1'"]]);
    });

    test("an unavailable Claude terminal does not leave a reservation", async () => {
      const { launch, state } = setup(fixture);
      const runner = stubRunner([]);
      expect((await launch({ source: claudeSource, env: {}, runner })).ok).toBeFalse();
      expect(runner.calls).toEqual([]);
      expect(pendingInteractiveLaunches(state)).toEqual({ ok: true, value: [] });
    });

    test("Codex receives only native options and one pinned request in the resolved worktree", async () => {
      const { launch, target, root } = setup(fixture);
      const calls: unknown[] = [];
      const result = await launch({
        source: codexSource,
        async launch(request, verify) {
          calls.push([request, verify().ok]);
          return { ok: true, value: {
            id: request.id, source: codexSource, observedCwd: target.path,
            async send(input, held) {
              calls.push([input, held().ok]);
              return { ok: true, value: true };
            },
          } };
        },
      });
      if (!result.ok) throw Error(result.reason);
      const { id, target: assigned } = result.value;
      expect(result.value).toEqual({ id, kind: "acknowledged", target: assigned });
      expect(assigned.cwd).toBe(target.path);
      expect(calls).toEqual([
        [{ id, start: { cwd: target.path }, name: "alpha resume 1" }, true],
        [[{ type: "text", text: expect.stringContaining("Stage A only") },
          { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") }], true],
      ]);
    });

    test("cancelling a silent Codex launcher releases the lease and preserves the reservation", async () => {
      const { launch, state } = setup(fixture);
      const cancel = new AbortController();
      let interrupted = false;
      const result = await launch({
        source: codexSource, cancel: cancel.signal,
        launch(_request, verify, signal) {
          cancel.abort();
          interrupted = signal.aborted && !verify().ok;
          return new Promise<never>(() => {});
        },
      });
      expect(interrupted).toBeTrue();
      expect(result).toMatchObject({ ok: false, kind: "outcome-unknown" });
      expect(existsSync(join(state, "workspace.lock"))).toBeFalse();
      expect(pendingInteractiveLaunches(state)).toMatchObject({ ok: true, value: [{ id: expect.any(String) }] });
    });

    for (const change of ["cwd", "id", "source", "branch", "rebase", "lease", "lost reply"]) {
      test("Codex preserves the pending start on " + change + " uncertainty", async () => {
        const { launch, state, target, linked } = setup(fixture);
        const calls: string[] = [];
        const host: CodexInteractiveLauncher = {
          source: codexSource,
          async launch({ id }) {
            calls.push(id);
            if (change === "branch") linked.git("switch", "-c", "switched");
            if (change === "rebase") {
              mkdirSync(join(linked.git("rev-parse", "--absolute-git-dir"), "rebase-merge"));
              expect(linked.git("status", "--porcelain")).toBe("");
            }
            if (change === "lease") writeFileSync(join(state, "workspace.lock"), "other");
            return { ok: true, value: {
              id: change === "id" ? "other" : id, source: change === "source" ? otherCodexSource : codexSource,
              observedCwd: change === "cwd" ? linked.dir + "/docs" : target.path,
              async send() {
                calls.push("prompt");
                throw Error("reply lost");
              },
            } };
          },
        };
        const outcome = await launch(host);
        expect(outcome).toMatchObject({ ok: false, kind: "outcome-unknown", id: calls[0] });
        if (change === "lost reply") expect((await launch(host)).ok).toBeFalse();
        expect(calls).toEqual(change === "lost reply" ? [expect.any(String), "prompt"] : [expect.any(String)]);
        expect(pendingInteractiveLaunches(state)).toMatchObject({ ok: true, value: [{ id: calls[0] }] });
      });
    }
  });
}
