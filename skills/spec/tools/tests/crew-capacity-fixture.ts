import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { CapacityInventory } from "../crew/worker-authority";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { registryReader, type CapacityReader } from "./support/runtime/codex/crew-registry-read";
import type { Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/session-doc";
import { lease, registryFixture } from "./crew-registry-fixture";
import { runText } from "./crew-worker-lifecycle-fixture";
import { enrolled } from "./machine-fixture";
import { gitStub } from "./stub-runner";
import type { Tree } from "./tree";

export function capacityFixture(tree: Tree) {
  const root = realpathSync(tree.root);
  const cwd = join(root, "main");
  const common = join(cwd, ".git");
  const worker = join(root, "worker");
  const other = join(root, "other");
  const origin = join(root, "origin.git");
  const foreign = join(other, ".git");
  for (const path of [worker, foreign, join(origin, "refs"), join(origin, "objects")]) mkdirSync(path, { recursive: true });
  tree.write("origin.git/HEAD", "ref: refs/heads/main");
  const run = "main/.git/spec-board/crew/run-alpha.md";
  tree.write(run, runText);
  const f = registryFixture(cwd, common);
  enrolled(root, [common, foreign]);

  const list = [cwd, worker].map((path, i) => "worktree " + path + "\0HEAD " + "a".repeat(40)
    + "\0branch refs/heads/" + (i ? "feat/alpha-pr-a" : "main") + "\0\0").join("");
  const git = gitStub({ commonDir: common, ident: "anton", answers: [
    ...f.board,
    [["git", "remote", "get-url", "origin"], { stdout: origin }],
    [["git", "remote", "get-url", "--all", "origin"], { stdout: origin }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: origin }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { stdout: list }],
  ] });
  const outside = gitStub({ commonDir: foreign });
  const attempts: string[] = [];
  const forbidden = (name: string): never => { attempts.push(name); throw Error(name); };
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git") return forbidden(argv.join(" "));
    return options?.cwd === other ? outside.run(argv) : git.run(argv);
  } };
  f.native.refreshWorkspace = async () => forbidden("paired workspace");
  const { state, samples, port } = capacityPort(common, foreign, f.live);
  const open = () => registryReader(cwd, "alpha", f.native, { runner, capacity: port });
  const reader = open();
  return { ...f, cwd, common, other, worker, foreign, run, state, reader, runner, attempts, samples, port, open,
    omitted: registryReader(cwd, "alpha", f.native, { runner, capacity: undefined }),
    read: () => reader("fresh", lease) };
}

function capacityPort(common: string, foreign: string, live: ReturnType<typeof registryFixture>["live"]) {
  const repositories: CapacityInventory["repositories"] = [common, foreign].map(repository => ({
    repository, claims: [], registrations: [], launches: [], jobs: [],
  }));
  const state = { current: true, roster: "[]" as string | undefined, repositories,
    configured: [LOCAL_CODEX, CLAUDE_CODE_SOURCE], complete: true, stale: false };
  const samples: string[] = [];
  const port: CapacityReader = {
    expected: { machine: "mac", repositories: [common, foreign], configured: state.configured },
    async observe(sample) {
      samples.push(sample);
      return { sample: state.stale ? "stale" : sample, machine: "mac", complete: state.complete,
        repositories: state.repositories, live, roster: state.roster };
    },
    current: async () => state.current,
  };
  return { state, samples, port };
}

export function exclusive(f: ReturnType<typeof capacityFixture>) {
  f.port.expected.configured = [LOCAL_CODEX];
  f.state.roster = undefined;
  f.live.snapshot.coverage = [{ source: LOCAL_CODEX, state: "complete" }, { source: CLAUDE_CODE_SOURCE, state: "verified-absent" }];
  return f.open();
}

type RegistryFixture = ReturnType<typeof registryFixture>;

export function pairedRegistry(f: RegistryFixture, spec: string, controller: { cwd: string; current(): Promise<boolean> },
  runner: Runner) {
  const { native, live } = f;
  const stopped: Agent = { id: "prior", sessionId: "finished", kind: "background", state: "stopped", cwd: controller.cwd };
  const capacity: CapacityReader = {
    expected: { machine: "mac", repositories: [native.common], configured: [LOCAL_CODEX, CLAUDE_CODE_SOURCE] },
    async observe(sample) {
      return {
        sample, complete: true, machine: native.holder.host, live, roster: JSON.stringify([stopped]),
        repositories: [{ repository: native.common, claims: [], registrations: [native.own.source], launches: [], jobs: [] }],
      };
    },
    current: () => controller.current(),
  };
  return registryReader(controller.cwd, spec, native, { runner, capacity });
}

export function registryGit(runner: Runner, attempts: string[], env: Record<string, string>): Runner {
  return { run(argv, options) {
    if (argv[0] !== "git") {
      attempts.push(argv.join(" "));
      throw Error("unexpected native request");
    }
    return runner.run(argv, { ...options, env: { ...options?.env, ...env } });
  } };
}
