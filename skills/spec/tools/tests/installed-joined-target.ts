import { fullCommit } from "../core/commit";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { loadSettings } from "../playbook/settings";
import { NOTES_LAYOUT, RECORD_LAYOUT, RECORD_REF } from "../record/layout";

export function fileTarget(origin: string, spec: string) {
  const bare = gitAt(origin, systemRunner);
  const refs = bare.out(["for-each-ref", "--format=%(objectname)", RECORD_REF]);
  if (!refs.ok) return false;
  if (!refs.value) return true;
  if (!fullCommit(refs.value)) return false;
  const joined = bare.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", "--name-only", refs.value, "--", "specs/" + spec]);
  return joined.ok && !joined.value;
}

export function joinedTarget({ cwd, origin }: { cwd: string; origin: string }, { spec, phase }: { spec: string; phase: string }) {
  const settings = loadSettings(cwd);
  if (settings.docs !== "main" || !settings.board.record) return false;
  const bare = gitAt(origin, systemRunner);
  const head = bare.out(["symbolic-ref", "HEAD"]);
  const tip = bare.out(["--no-replace-objects", "rev-parse", "--verify", RECORD_REF]);
  if (!head.ok || head.value !== "refs/heads/main" || !tip.ok || !fullCommit(tip.value)) return false;
  const load = (path: string) => {
    const result = bare.out(["--no-replace-objects", "cat-file", "blob", tip.value + ":" + path]);
    return result.ok ? parseJson(result.value) : undefined;
  };
  const plan = readSpecDoc(load(specDocPath(spec))).doc;
  const row = readPhaseDoc(load(phaseDocPath(spec, phase))).doc;
  if (plan?.name !== spec || plan.layout < NOTES_LAYOUT || plan.layout > RECORD_LAYOUT
    || !plan.phases.includes(phase) || row?.id !== phase || !row.handoff) return false;
  return { tip: tip.value, spec, phase, planVersion: plan.planVersion, tasks: row.tasks, handoff: row.handoff };
}

export function loseJoinedNoteReply(bound: Parameters<typeof joinedTarget>[0], target: Parameters<typeof joinedTarget>[1], note: string) {
  const prior = joinedTarget(bound, target);
  if (!prior || prior.handoff.note === note) return false;
  const run = systemRunner.run.bind(systemRunner);
  let lost = false;
  systemRunner.run = (argv, options) => {
    if (argv[0] !== "git" || argv[1] !== "push") return run(argv, options);
    const sha = argv[6]?.split(":")[0];
    if (lost || options?.cwd !== bound.cwd || argv.length !== 7 || argv[2] !== "--porcelain" || argv[3] !== "--no-verify"
      || argv[4] !== "--force-with-lease=" + RECORD_REF + ":" + prior.tip || argv[5] !== "origin"
      || !sha || !fullCommit(sha) || argv[6] !== sha + ":" + RECORD_REF) throw Error("unexpected trial publication");
    const result = run(argv, options);
    if (result.code) return result;
    const landed = joinedTarget(bound, target);
    if (!landed || landed.tip !== sha || landed.handoff.note !== note) throw Error("cannot verify disposable note");
    lost = true;
    return { ...result, code: 1, stdout: "", stderr: "lost joined note acknowledgement" };
  };
  return true;
}
