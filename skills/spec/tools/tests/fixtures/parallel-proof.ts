import { lstatSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { prBranch } from "../../plan/docs/pr-doc";
import { validateRecordDoc } from "../../plan/kinds";
import { PLAN_INTENTS } from "../../plan/plan-intents";
import { readWritablePlan } from "../../plan/state-source";
import { RECORD_LAYOUT, RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { recordLayout } from "../../record/view";
import { writeRecord } from "../../record/write";
import { isolatedRunner, repoWithOrigin } from "../git-repo";
import { load } from "../installed-claude-file-stream";
import { marker, parallelMarker, proofProjectAt } from "../installed-file-proof-catalogs";
import { parallelPilot } from "../installed-parallel-handoff";

const prefix = "spec-driven-parallel-";
const pilotBranch = prBranch("alpha", "default");
const peerBranch = prBranch("alpha", "B");
const receipt = ".spec-driven-parallel-seed.json";
const title = "Fixture notice for phase 2";

function refuse(): never {
  throw Error("Use seed or advance with the exact pristine parallel fixture before any claim or registration.");
}

function output(git: Git, ...args: string[]) {
  const read = git.out(["--no-replace-objects", ...args]);
  return read.ok ? read.value : refuse();
}

function snapshot(root: string) {
  if (realpathSync(root) !== root || !basename(root).startsWith(prefix)) return refuse();
  const pilot = join(root, "pilot");
  const peer = join(root, "peer");
  const { origin, key } = proofProjectAt(root, pilot, process.env, isolatedRunner, "parallel");
  const bare = gitAt(origin, isolatedRunner);
  const main = output(bare, "rev-parse", "refs/heads/main");
  const tip = output(bare, "rev-parse", RECORD_REF);
  const refs = ["main", pilotBranch, peerBranch].map(branch => main + " refs/heads/" + branch);
  if (!fullCommit(main) || !fullCommit(tip) || output(bare, "symbolic-ref", "HEAD") !== "refs/heads/main"
    || !isDeepStrictEqual(output(bare, "show-ref").split("\n").sort(), [...refs, tip + " " + RECORD_REF].sort())) return refuse();
  for (const [cwd, branch] of [[pilot, pilotBranch], [peer, peerBranch], [join(root, "work"), "main"]] as const) {
    const git = gitAt(cwd, isolatedRunner);
    const id = claimOriginKey(git);
    if (realpathSync(cwd) !== cwd || !lstatSync(join(cwd, ".git")).isDirectory()
      || output(git, "rev-parse", "--show-toplevel") !== cwd || output(git, "remote") !== "origin"
      || !id.ok || id.value !== key
      || output(git, "symbolic-ref", "HEAD") !== "refs/heads/" + branch || output(git, "rev-parse", "HEAD") !== main
      || output(git, "--no-optional-locks", "status", "--porcelain")) return refuse();
  }
  return { root, pilot, peer, origin, key, main, tip, pilotBranch, peerBranch };
}

function seed() {
  const repo = repoWithOrigin(prefix);
  try {
    const { target } = parallelPilot(repo, isolatedRunner);
    const pilot = repo.clone("pilot");
    pilot.git("switch", "-q", "--track", "origin/" + target.branch);
    const root = realpathSync(repo.root);
    writeFileSync(join(root, ".spec-driven-file-proof"), marker, { flag: "wx" });
    writeFileSync(join(root, ".spec-driven-parallel-proof"), parallelMarker, { flag: "wx" });
    const prepared = snapshot(root);
    writeFileSync(join(root, receipt), JSON.stringify(prepared), { flag: "wx" });
    return prepared;
  } catch (error) { repo.cleanup(); throw error; }
}

async function advance(root: string) {
  const before = snapshot(root);
  const current = () => isDeepStrictEqual(snapshot(root), before)
    && load(join(root, receipt), 4096).text === JSON.stringify(before);
  if (!current()) return refuse();
  const port = gitRecordPort(gitAt(join(root, "work"), isolatedRunner));
  if (!port) return refuse();
  const rename = PLAN_INTENTS.set.plan({ spec: "alpha", phase: "2", fields: { title } });
  const result = await writeRecord({
    ...port,
    push(commit, lease) {
      if (lease.kind !== "at" || lease.sha !== before.tip || !current()) return refuse();
      return port.push(commit, lease);
    },
  }, view => {
    const plan = readWritablePlan(view, "alpha");
    if (view.tip.kind !== "at" || view.tip.sha !== before.tip || recordLayout(view) !== RECORD_LAYOUT
      || !plan || plan.spec.joinedFrom !== before.main || plan.spec.planVersion !== 1 || plan.phases[1]?.title !== "Phase 2"
      || view.paths().some(path => path.startsWith("sessions/"))) return refuse();
    const intent = rename(view);
    if (!("ops" in intent)) return refuse();
    return { ...intent, message: "QA fixture only: rename alpha phase 2 for a plan notice" };
  }, { validate: validateRecordDoc });
  if (result.kind !== "landed") return refuse();
  return { fixture: "phase-title", previous: before.tip, tip: result.tip, title, version: 2 };
}

async function run(args: string[]) {
  const env = process.env;
  const git = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" };
  if (env.PROOF_PARALLEL !== "1" || Object.entries(git).some(([key, val]) => env[key] !== val)
    || Object.keys(env).some(key => key.startsWith("GIT_") && !Object.hasOwn(git, key))) return refuse();
  if (args.length === 1 && args[0] === "seed") return seed();
  if (args.length === 2 && args[0] === "advance" && args[1]) return advance(args[1]);
  return refuse();
}

if (import.meta.main) {
  try { console.log(JSON.stringify(await run(Bun.argv.slice(2)))); }
  catch (error) {
    console.error(error instanceof Error ? error.message : "Parallel fixture failed");
    process.exitCode = 1;
  }
}
