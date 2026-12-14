import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { claimOriginKey } from "../claims/managed-store";
import { readOriginClaims } from "../claims/remote-read";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { questionDocPath, validateRecordDoc } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedSelection, installedWriterHost, type InstalledSelection } from "../runtime/codex/installed-selection";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { installedPair } from "../runtime/codex/ownership-entry";
import type { PhaseBinding } from "../runtime/codex/phase-binding";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import type { TestRepo } from "./git-repo";
import { installedFixture, own as actors } from "./installed-writer-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { cannedGh } from "./stub-runner";
import { joinedFiles } from "./tree";

const own = actors.codex;
const legacySource = actors.claude.source;
const holder = { host: hostname(), user: "spec-tests" };
const branch = "feat/alpha";
const row = phaseDoc({ handoff: { note: "Continue here.\n", by: "prior", at: "2026-12-11T21:00:00Z" },
  tasks: [task({ id: "1.1" }), task({ id: "1.2", text: "Keep working" })] });

export interface PhaseRunners {
  runner: Runner;
  asyncRunner: AsyncRunner;
}

function recordingGit(isolated: PhaseRunners) {
  const sends: string[] = [];
  const network: string[] = [];
  const unexpected: string[] = [];
  function check(argv: readonly string[]) {
    if (argv[0] !== "git") {
      unexpected.push(argv.join(" "));
      throw Error("Git only");
    }
    if (argv.some(a => ["fetch", "push", "ls-remote"].includes(a))) network.push(argv.join(" "));
    if (argv.includes("push")) sends.push(argv.at(-1)!);
  }
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "gh" && argv[1] === "pr" && argv[2] === "view" && argv[3] === "feat/alpha")
      return { code: 1, stdout: "", stderr: "no pull requests found" };
    check(argv);
    return isolated.runner.run(argv, options);
  } };
  const git: AsyncRunner = { run(argv, options) {
    check(argv);
    return isolated.asyncRunner.run(argv, options);
  } };
  return { runner, asyncRunner: cannedGh(git, [[["gh"], { stdout: "[]" }]]), sends, unexpected, network };
}

function phases(plan: FixturePlan) {
  if (plan === "gate") return [phaseDoc({ ...row, tasks: [task(), task({ id: "1.2", gate: true, text: "Gate: review" })] })];
  return plan === "choice" ? [row, phaseDoc({ id: "2", handoff: { ...row.handoff!, note: "Second option.\n" } })] : [row];
}

type FixturePlan = "gate" | "paused" | "parked" | "choice" | "main" | "branch" | "file-main" | "answered";

async function publish(repo: TestRepo, runner: Runner, plan: FixturePlan) {
  const policy = plan === "branch" ? "branch" : "main";
  const joined = plan === "gate" || plan === "main" || plan === "answered" || plan === "choice" || plan === "parked";
  if (joined) {
    repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
    joinedFiles(repo, phases(plan));
  } else {
    repo.write(SETTINGS_FILE, "---\ndocs: " + policy + "\n---\n");
    const status = plan === "paused" ? "paused" : "active";
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: " + status + "\nowner: spec-tests\n---\n# Alpha\n");
    repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work (phases/phase-1.md)\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "# Work\n\n## Deliverables\n- [ ] Work\n");
    repo.write("docs/specs/alpha/in-flight/phase-1.md", "Continue here.\n");
  }
  repo.write("docs/specs/_ledger/phase.md", "---\nkind: gotcha\npaths: [src/**]\n---\n# Preserve alpha history\n");
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-qb", branch);
  repo.write("src/alpha.ts", "existing work");
  repo.commitAll("feature");
  repo.git("push", "-q", "origin", branch);
  const head = repo.git("rev-parse", "HEAD");
  const git = gitAt(realpathSync(repo.dir), runner);
  const target = { spec: "alpha", phase: "1", docs: policy, defaultBranch: "main", branch, head } as const;
  const location = entryFile(git, own, target);
  const origin = claimOriginKey(git);
  if (!location.ok || !origin.ok || !origin.value) throw Error("missing fixture origin or entry");
  return { target, git, origin: origin.value, file: location.value, tip: joined ? await seedBoard(git, plan) : undefined };
}

async function seedBoard(git: ReturnType<typeof gitAt>, plan: FixturePlan) {
  const records = gitRecordPort(git);
  if (!records) throw Error("missing origin");
  const docs = joinedDocs("alpha", phases(plan), { layout: RECORD_LAYOUT, owner: holder.user });
  const answer = { text: "Keep the original order.", at: "2026-12-10T16:00:00Z", by: "owner" };
  const questions = plan === "answered" || plan === "parked" ? {
    [questionDocPath("alpha", "q1")]: questionDoc({ about: "alpha#1", ...(plan === "answered" && { answer }) }),
  } : {};
  const seed = await writeRecord(records, () => ({ ops: Object.entries({ ...docs, ...questions }).map(([path, doc]) => ({ op: "create", path, doc })) }),
    { validate: validateRecordDoc });
  if (seed.kind !== "landed") throw Error(JSON.stringify(seed));
  return seed.tip;
}

function writers(repo: TestRepo, originKey: string) {
  const cwd = realpathSync(repo.dir);
  const roots = { claude: join(realpathSync(repo.root), "peer"), codex: realpathSync(join(import.meta.dir, "../../../..")) };
  copyCandidateFiles(roots.claude);
  const asset = inspectCandidate(roots.claude);
  if (!asset.ok) throw Error(asset.reason);
  const { version, revision } = asset.value;
  const f = installedFixture({ cwd, roots, version, revision }, "codex", installedSelection);
  const executionPath = join(roots.codex, "skills/spec/SKILL.md");
  const input: InstalledSelection = { ...f.input, executionPath, async read(dir, src, signal) {
    const result = await f.input.read(dir, src, signal);
    if (!result.ok) return result;
    if (src.runtime === "claude") return { ok: true, value: { ...result.value, sessions: [] } };
    for (const item of result.value.sessions) for (const proof of item.receipts) {
      if (proof.kind === "codex-skill" && "params" in proof)
        proof.params = { threadId: own.id, input: [{ type: "skill", name: "spec", path: executionPath }] };
    }
    return result;
  } };
  f.initial.sessions = f.initial.sessions.filter(s => s.ref.source.runtime === "codex");
  const pair = { cwd, own, runtime: "codex", revision, claudeRoot: roots.claude, codexRoot: roots.codex } as const;
  const checked = installedPair(pair);
  if (!checked.ok) throw Error(checked.reason);
  const generation = crypto.randomUUID();
  const installations = checked.value;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  return { f, pair, cwd, executionPath, generation, installations, input };
}

function readers(setup: ReturnType<typeof writers>, git: ReturnType<typeof recordingGit>) {
  const { cwd, f: { initial } } = setup;
  const common = join(cwd, ".git");
  const startDirs = new Map<string, string>();
  const claudeProcesses = new Map<string, { pid: number; procStart: string }>();
  const workspace = { snapshot: initial, startDirs, claudeProcesses };
  return {
    own, holder, common, initial, initialStartDirs: startDirs, initialClaudeProcesses: claudeProcesses,
    async refreshWorkspace() { return { ok: true, value: workspace } as const; },
    async refreshSessions() { return { ok: true, value: initial } as const; },
    async read() {
      const result = await loadRuntimeBoardInputs(cwd, { local: false }, {
        runner: git.runner, asyncRunner: git.asyncRunner, legacySource,
        remote: { holder, legacySource: () => legacySource, read: readOriginClaims(git.runner) },
        readers: initial.coverage.map(({ source }) => ({ source, read: async () => ({
          sessions: initial.sessions.filter(s => s.ref.source.runtime === source.runtime),
          coverage: initial.coverage.filter(row => row.source.runtime === source.runtime),
        }) })),
      });
      return result.ok ? { ok: true, value: { ...result.value, ...workspace } } as const : result;
    },
  };
}

export async function phaseFixture(repo: TestRepo, runners: PhaseRunners, policy: FixturePlan = "main") {
  const git = recordingGit(runners);
  const published = await publish(repo, git.runner, policy);
  const setup = writers(repo, published.origin);
  const native = readers(setup, git);
  const { f, input, generation, executionPath, pair } = setup;
  const loaded = await native.read();
  if (!loaded.ok) throw Error(loaded.reason);
  const inputs = loaded.value;
  const project = { ...f.project, holder, protectedWorkspaces: inputs.worktrees };
  const checkout = { cwd: setup.cwd };
  let checks = 0, nativeReads = 0;
  const read = native.read;
  native.read = () => { nativeReads++; return read(); };
  const trace = () => [checks, nativeReads, f.reads.length, f.claude.calls.length, f.requests.length];
  const env = { CODEX_THREAD_ID: own.id };
  function turn(selectionId: string) {
    f.selectionIds.codex = selectionId;
    const selection = { ...pair, selectionId };
    const ports = { runner: git.runner, native: async () => ({ ok: true, value: native } as const),
      readHost: installedWriterHost(input, f.deps), async current() {
        checks++;
        return f.selectionIds.codex === selectionId;
      } };
    return { selection, ports };
  }
  const capture = { completed: true, answer: "That one" };
  function observe(request: string, selectionId: string, originalTurn: string, question?: string): PhaseBinding {
    const { ports } = turn(selectionId);
    return {
      target: published.target, cwd: () => checkout.cwd, env, generation, native, inputs, project, input, catalogs: f.deps,
      runner: git.runner, selectionId, originalTurn, replyTo: question ? originalTurn : undefined, binding: "observed:" + request,
      matchesRequest: text => text === request, matchesQuestion: text => text === question,
      matchesAnswer: text => !!question && text === capture.answer,
      readReply: async () => question ? capture.answer : undefined,
      current: ports.current,
      completed: async id => capture.completed && id === "reply",
    };
  }
  function run(args: string[], action: "resume" | "execute" | "confirm", question?: string, originalTurn = "first") {
    const request = action === "execute" ? "execute alpha 1" : args.length === 2 ? "resume alpha" : "resume alpha 1";
    const reply = action === "confirm";
    const port = observe(request, reply ? "reply" : originalTurn, originalTurn, question);
    return runCoordinationRequest(reply ? ["reply", ...args] : args, undefined, port);
  }
  git.sends.length = 0;
  return { ...git, ...published, ...setup, native, env, turn, trace, run, checkout, observe, capture };
}
