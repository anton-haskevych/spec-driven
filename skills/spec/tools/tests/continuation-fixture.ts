import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runContinuationEntry, type ContinuationDeps } from "../launch/continuation-entry";
import { recordedPort, type RecordedHosts } from "../launch/interactive-request";
import { nextSessions, type RoutingEvidence } from "../launch/routing";
import type { CandidateAssets } from "../runtime/codex/candidate";
import { sessionKey } from "../runtime/identity";
import type { SessionSnapshot, SourceRef } from "../runtime/sessions";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import { baseRef, board, readyRow } from "./board-factories";
import { interactivePortFixture } from "./interactive-port-fixture";
import { claimant, claudeSource, runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";

interface Fixture {
  project: string;
  targets: ManagedTarget[];
  workspace: ManagedTreeDeps;
  candidate: CandidateAssets;
  source?: SourceRef;
  reply?: string;
  host?: string;
}

export function continuationFixture({ project, targets, workspace, candidate, source = LOCAL_CODEX, reply = "1", host }: Fixture) {
  const own = { source, id: "owner" };
  const sources = [LOCAL_CODEX, claudeSource];
  const current = board({ here: project, me: "Anton" });
  current.base.sha = targets[0]!.base.head;
  current.lanes.ready = targets.map(({ path }, i) => readyRow({
    phase: String(i + 1), prGroup: ["A", "B", "C"][i], target: { workspace: path },
  }));
  const routing: RoutingEvidence = {
    board: current, session: own, targets,
    installations: sources.map(source => ({ ...candidate, source, skill: join(candidate.root, "skills/spec/SKILL.md") })),
  };
  const choice = { reply, host, latest: nextSessions(own, current, current.lanes.ready) };
  const approval = structuredClone(choice);
  const caller = runtimeSession(own, { cwd: project, status: "busy" });
  const snapshot: SessionSnapshot = { sessions: [caller], coverage: sources.map(source => ({ source, state: "complete" })) };
  const startDirs = new Map([[sessionKey(own), project]]);
  const codex = interactivePortFixture(targets[0]!.path);
  codex.replies.set("thread/read", { thread: { ...codex.thread, name: "alpha execute 1" } });
  const terminal = stubRunner([[["tmux"], {}]]);
  const deps: ContinuationDeps & RecordedHosts = {
    portFor: selected => recordedPort(project, selected, deps),
    workspace: {
      ...workspace, own, sources,
      async read() {
        const result = await workspace.read();
        if (!result.ok) return result;
        return { ok: true, value: { ...result.value, snapshot, startDirs, routing } };
      },
      async refreshSessions() { return { ok: true, value: { snapshot, startDirs } }; },
    },
    async readApprovedChoice() { return { ok: true, value: approval }; },
    codex, claude: { source: claudeSource, env: { TMUX: "1" }, runner: terminal },
  };
  const run = () => runContinuationEntry(project, choice, deps);
  return { run, choice, approval, routing, current, caller, snapshot, deps, terminal, codex };
}

export function isolatedContinuation(reply = "1", host?: string, groups = ["a", "b"], source?: SourceRef) {
  const project = "/repo";
  const git = stubRunner([]);
  const base = { branch: "main", url: "/origin", head: "a".repeat(40) };
  const targets = groups.map(group => ({
    branch: "feat/alpha-pr-" + group, path: "/trees/" + group, head: "b".repeat(40), base,
  }));
  const f = continuationFixture({
    project, targets, reply, host, source,
    candidate: { root: "/plugin", revision: "sha256:" + "f".repeat(64), version: "1" },
    workspace: {
      home: "/home", runner: git, sources: [], own: claimant,
      verifyWriter: verify => verify(),
      async read() {
        return { ok: true, value: {
          currentPath: project, base: baseRef({ sha: base.head }), documents: [], remoteDocuments: [], local: [], remote: [],
          worktrees: [], baseStates: new Map(), snapshot: { sessions: [], coverage: [] }, startDirs: new Map(),
        } };
      },
      async refreshSessions() { throw Error("unexpected refresh"); },
    },
  });
  return { ...f, git };
}
