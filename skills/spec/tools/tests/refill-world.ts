import type { BoardInputs } from "../board/inputs";
import { cloudLaunch } from "../crew/actions/launch-cloud";
import type { Result } from "../core/result";
import { crewBoard } from "../commands/crew/crew-board";
import { crewLauncher } from "../commands/crew/crew-launcher";
import { previewCrew } from "../commands/crew/preview-crew";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import { tick } from "../crew/actions/tick";
import { startsAtOnce } from "../crew/rules/crews";
import { factsOf } from "../crew/crew-facts";
import { factsHere } from "../crew/last-look";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import type { CloudNative } from "../runtime/worker-host";
import { boardInputs, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { FIX } from "./lane-world";

export async function refillWorld(count: number) {
  const f = await crewInHub({ spec: "alpha", workers: 0 });
  const { deps, crews, root } = f;
  f.tree.write(SETTINGS_FILE, "---\ncloud:\n  ready: setup.sh\n---\n");
  f.tree.write("setup.sh", "bun install\n");
  deps.env = { ...deps.env, CODEX_HOME: root };
  deps.claudeHome = f.lane;
  const run = f.runs()[0]!.id;
  const start = (...args: string[]) => startOrTakeOver(root, ["--spec", "alpha", ...args], crews, deps);
  const calls: string[] = [], usage: string[] = [];
  const controls = { observe: undefined as undefined | (() => Promise<Result<BoardInputs>>), beforeIssue: async () => {}, declined: false, refused: false, lost: false };
  const native = (name: CloudNative["name"], home: string): CloudNative => ({
    ...deps.hosts[name], name, usage: { label: name, line: () => name,
      read: folder => { usage.push(name + folder); return undefined; },
      refresh: async (_, folder) => { usage.push(name + folder); } },
    async start({ title, cwd }, gate) {
      await controls.beforeIssue();
      if (controls.declined) return { kind: "not-started", reason: "provider refused" };
      const refused = await gate({ title, cwd }, () => calls.push(name + home));
      if (refused || controls.refused) return { kind: "not-started", reason: refused ?? "provider refused" };
      return controls.lost ? { kind: "uncertain", reason: "lost receipt" } : { kind: "started", worker: { id: "session_test" } };
    },
  });
  const claude = native("claude-cloud", deps.claudeHome), codex = native("codex-cloud", "unbound");
  deps.cloudAt = home => native("claude-cloud", home);
  deps.hosts = { ...deps.hosts, "claude-cloud": claude, "codex-cloud": { ...codex, forHome: home => native("codex-cloud", home) } };
  const board = lanesOf(f, count);
  const pass = async (background = false) => {
    const current = f.runs()[0]!, by = current.overseer!;
    const boards = { world: async () => ({ ok: true as const, value: selectionWorld(board(), deps.now()) }), observe: controls.observe ?? (async () => ({ ok: true as const, value: board() })) };
    const picker = crewBoard({ root, crews, deps, boards, run, by, background, noLaunch: false }, { done: [], forYou: [] });
    const workers = crewLauncher(crews, root, deps, picker.starting);
    workers.place = async w => ({ ok: true, value: { cwd: root + "/" + w.target } });
    workers.request = async w => ({ ok: true, value: { title: w.title, cwd: w.cwd!, prompt: "assigned" } });
    if (controls.observe) Object.assign(workers, checkedPlacement(f, workers.folder, picker.starting.objection));
    return tick({ by, store: crews.store, workers, carry: async () => {}, settle: async () => {},
      atOnce: startsAtOnce(current), newId: () => crypto.randomUUID(),
      choose: rows => picker.choose(rows, { seen: workers.seen, wordsOf: async () => undefined }) }, run);
  };
  return { ...f, calls, usage, start, controls, lanes: board, dispatch: pass,
    look: () => factsHere(factsOf(crews, run), new Set()).get("crew"),
    preview: () => previewCrew(root, "alpha", crews, deps, { board: board() }) };
}

function lanesOf(f: CrewInHub, count: number) {
  const specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
  const ids = Array.from({ length: count + 1 }, (_, i) => String(i + 1));
  return () => {
    const lanes = ids.map(id => ({ id, pr: "L" + id, needs: id === ids.at(-1) ? ["1"] : [] }));
    const phases = lanes.map(({ id, pr, needs }) => phaseState({ id, liveTasks: { record: id, lines: ["build"], prose: "work" }, done: f.state.done.includes(id), edges: phaseEdges({ pr, needs, declared: true }) }));
    const spec = specFixture("alpha", { phases, reviewed: true });
    spec.node.specBranch = specBranch;
    const docs = joinedDocs("alpha", lanes.map(lane => phaseDoc({ ...lane, tasks: [task({ id: lane.id + ".1",
      ...(f.state.done.includes(lane.id) && { done: true, evidence: FIX + " on origin/feat/alpha" }) })] })), { specBranch });
    return boardInputs([spec], { sessions: f.deps.liveSessions(), plans: planSourceOf({ kind: "read", live: true, view: viewOf(docs) }) });
  };
}

function checkedPlacement(f: CrewInHub, folder: ReturnType<typeof crewLauncher>["folder"], objection: ReturnType<typeof crewBoard>["starting"]["objection"]) {
  return cloudLaunch({
    folder,
    objection,
    async claim() { return { ok: true, value: undefined }; },
    async publish() { return { ok: true, value: f.git.head }; },
    async brief(w) { return { ok: true, value: { title: w.title, cwd: w.cwd!, prompt: "assigned" } }; },
    async cut() { return { ok: true, value: undefined }; },
  }, f.now);
}

export function connectedOrigin(f: CrewInHub) {
  f.deps.place = async (_, phase) => ({ ok: true, value: { kind: "found", branch: "feat/alpha-pr-l" + phase, path: f.root + "/" + phase } });
  const { run } = f.deps.runner;
  f.deps.runner.run = (args, opts) => {
    if (args.includes("status")) return { code: 0, stdout: "", stderr: "" };
    if (args.includes("ls-remote")) return { code: 0, stdout: "", stderr: "" };
    if (args.includes("get-url")) return { code: 0, stdout: "origin", stderr: "" };
    if (args.includes("symbolic-ref")) return { code: 0, stdout: "origin/main", stderr: "" };
    return run(args, opts);
  };
}
