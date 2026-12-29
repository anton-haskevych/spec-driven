import { selectionWorld } from "../commands/crew/tick-ports";
import { prBranch, type PrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { crewInHub } from "./crew-in-hub";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, specDoc, task } from "./record-factories";

const spec = "alpha";
const cut = { cutFrom: "a".repeat(40), shipAlone: ["A"] };
const merged = { number: 20, state: "merged", mergedSha: "b".repeat(40) } as const;
const final = prDoc({ group: "default", branch: "feat/alpha", headRefOid: "c".repeat(40), ...merged });

export async function resumedCrew() {
  const f = await crewInHub({ spec, workers: 3 });
  const placed: string[] = [];
  const { place, runner } = f.deps;
  const { run } = runner;
  const history = { kind: "shared" };
  runner.run = (args, options) => {
    const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
    if (args[1] === "ls-remote" && args.includes("refs/spec-board/record")) return ok("t1\trefs/spec-board/record");
    if (args.includes("-S")) {
      if (history.kind === "unknown") return { code: 128, stdout: "", stderr: "history unavailable" };
      return ok(history.kind === "independent" ? "" : "d".repeat(40));
    }
    if (args[2] === "show")
      return ok(JSON.stringify(args[3]?.includes("^:") ? specDoc({ name: spec, specBranch: cut }) : final));
    return run(args, options);
  };
  f.deps.place = async (...args) => { placed.push(args[1]); return place!(...args); };
  let current = f.board();
  f.deps.observeBoard = async () => ({ ok: true, value: current });
  function show(groups: string[], state: PrDoc["state"] = "merged", active = false) {
    const phases = groups.map((pr, i) => {
      const id = String(i + 1);
      const late = task({ id: id + ".1", done: true, doneAt: "2026-12-02T00:00:00Z", evidence: "e".repeat(40) });
      return phaseDoc({ pr, id, ...(pr === "C" && { tasks: [late] }) });
    });
    if (groups[2] === "C") phases.push(phaseDoc({ id: "4", code: false, needsMerged: ["3"] }));
    const docs = groups.map(group => prDoc({ group, branch: prBranch(spec, group), ...(!active && group !== "A" && history.kind !== "independent" && merged) }));
    docs.push({ ...final, state });
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf({
      ...joinedDocs(spec, phases, { layout: 5, ...(active && { specBranch: cut }) }),
      ...Object.fromEntries(docs.map(doc => [prDocPath(spec, doc.group), doc])),
    }) });
    const fixture = specFixture(spec, { phases: plans.state({ name: spec, dir: f.root }).phases });
    if (active) fixture.node.specBranch = cut;
    const board = boardInputs([fixture], { plans, sessions: f.deps.liveSessions(), workspaces: f.board().workspaces });
    Object.assign(f.extra, selectionWorld(board, NOW));
    current = board;
  }
  function assign() {
    const run = f.runs()[0]!, session = "bbbb0001-1234-4567-8912-123456789abc";
    f.processes.push({ sessionId: session, state: "live", cwd: f.root });
    f.add({ workers: [{ id: "assigned", project: run.project, run: run.id, host: "claude", kind: "execute", spec,
      target: "2", title: "alpha execute 2", madeAt: f.now(), state: "started", slot: 1, session, cwd: f.root, branch: prBranch(spec, "B") }] });
  }
  return { ...f, placed, history, show, assign };
}
