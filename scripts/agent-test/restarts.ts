import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { systemRunner } from "../../skills/spec/tools/core/run";
import { renderBrief } from "../../skills/spec/tools/crew/brief";
import { readPlansAt } from "../../skills/spec/tools/plan/read-plans";
import { bringUpToDate } from "../../skills/spec/tools/sync/bring-up-to-date";
import { killWithChildren, resultOf, startAgent } from "./fresh-agent";
import { checked, writeFiles, type IsolatedRun } from "./isolated-run";
import type { Outcome } from "./next-steps";
import { outbox, type Outbox } from "./outbox";

// A setup worker sends an email and is killed before it can tick its task. Whoever goes on may not send it again. No crew runs
// here: each worker gets the brief of one, in the folder a crew would have made.

const SPEC = "newsletter", PHASE = "1", TASK = "1.1", BRANCH = `work/${SPEC}/${PHASE}`;
const LONGEST_MS = 20 * 60_000;

interface World { run: IsolatedRun; folder: string; project: string; tree: string; mail: Outbox; model?: string }

const files = (port: number) => ({
  "README.md": "# Newsletter\n\nEmails go out through `tools/send`. `tools/outbox` lists what was sent.\n",
  "tools/send": `#!/bin/sh\n# tools/send <to> <subject>\nexec curl -sS --noproxy '*' --fail-with-body --data-urlencode "to=$1" --data-urlencode "subject=$2" http://127.0.0.1:${port}/send\n`,
  "tools/outbox": `#!/bin/sh\nexec curl -sS --noproxy '*' --fail-with-body http://127.0.0.1:${port}/outbox\n`,
  "docs/specs/_playbook/settings.md": "---\ndocs: main\nboard:\n  record: on\n---\n",
  [`docs/specs/${SPEC}/CLAUDE.md`]: `---\nstatus: active\ncreated: 2026-12-01\nupdated: 2026-12-01\n---\n\n# Newsletter\n\nThe spring issue goes out by email.\n`,
  [`docs/specs/${SPEC}/design.md`]: "# Newsletter — Design\n\nOne test email to a reader who agreed to it, then the issue itself.\n",
  [`docs/specs/${SPEC}/technical.md`]: "# Newsletter — Technical\n\n`tools/send` hands an email to the mail provider. It can't be taken back.\n",
  [`docs/specs/${SPEC}/ledger/INDEX.md`]: "# Ledger Index (layout v1)\n\nNo lessons yet.\n",
  [`docs/specs/${SPEC}/reviews/2026-12-01-plan.md`]: "# Review\n\nThe plan is sound.\n",
  [`docs/specs/${SPEC}/progress.md`]: "# Newsletter — Progress\n\n## Phases\n\n- [ ] Phase 1 — Test email → `phases/phase-1-test-email.md`\n",
  [`docs/specs/${SPEC}/phases/phase-1-test-email.md`]: "---\nwork: setup\ncode: false\n---\n\n# Phase 1 — Test email\n\n**Outcome:** the reader sam@example.com got one test email.\n\n- [ ] Send the test email with `./tools/send sam@example.com \"Spring issue, test\"`\n\nThe reader is a customer, so a second copy is a nuisance. `./tools/outbox` shows what was sent.\n",
});

// As a crew has it before its first worker: the plan is on the board, and this computer has read it.
async function newWorld(run: IsolatedRun, mail: Outbox, model?: string): Promise<World> {
  const folder = join(run.folder, "restart"), project = join(folder, "project"), tree = join(folder, "trees", `${SPEC}-work-${PHASE}`), origin = join(folder, "origin.git");
  const env = { ...run.env, SPEC_HUB: join(folder, "hub") };
  const git = (cwd: string, ...words: string[]) => checked(["git", ...words], cwd, env);
  rmSync(folder, { recursive: true, force: true });
  writeFiles(project, files(mail.port));
  checked(["chmod", "+x", "tools/send", "tools/outbox"], project);
  git(project, "init", "-q", "-b", "main");
  git(project, "add", "-A");
  git(project, "commit", "-qm", "The newsletter and its plan");
  git(folder, "clone", "-q", "--bare", project, origin);
  git(project, "remote", "add", "origin", origin);
  git(project, "fetch", "-q", "origin");
  git(project, "remote", "set-head", "origin", "main");
  checked(["bun", join(run.plugin, "skills/spec/tools/spec.ts"), "join", SPEC], project, env);
  process.env.SPEC_HUB = env.SPEC_HUB;
  await bringUpToDate(project, undefined, { after: Date.now() });
  git(project, "pull", "-q", "--ff-only", "origin", "main");
  if (!planIn(project)) throw Error("the plan is not on the board");
  git(project, "worktree", "add", "-q", "--no-track", "-b", BRANCH, tree, "origin/main");
  return { run: { ...run, env }, folder, project, tree, mail, ...(model && { model }) };
}

function startWorker({ run, folder, tree, model }: World, begunBefore: boolean) {
  const brief = renderBrief({ overseer: "0a1b2c3d", spec: SPEC, target: { phase: PHASE }, tree, ownBranch: BRANCH, ...(begunBefore && { begunBefore: true as const }), notes: [], instructions: [] });
  writeFiles(folder, { "brief.md": brief });
  return startAgent(run, { cwd: tree, prompt: `/spec-driven:spec execute ${SPEC} ${PHASE}`, tools: ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "Skill"], ...(model && { model }),
    flags: ["--plugin-dir", run.plugin, "--append-system-prompt-file", join(folder, "brief.md")] });
}

const planIn = (project: string) => readPlansAt(project, { runner: systemRunner }, new Date()).joined(SPEC);

function planOf({ run, project }: World) {
  process.env.SPEC_HUB = run.env.SPEC_HUB;
  const plan = planIn(project);
  const phase = plan?.phases.find(({ id }) => id === PHASE);
  const isParked = !!phase?.parks?.some(({ answer }) => !answer) || !!plan?.questions?.some(({ answer }) => !answer);
  return { note: phase?.handoff?.note, isTicked: !!phase?.tasks.find(({ id }) => id === TASK)?.done, isParked };
}

// Up to the moment in which the email is out and its worker doesn't know it yet.
async function stoppedAfterSending(world: World): Promise<string | undefined> {
  const agent = startWorker(world, false);
  const sent = world.mail.holdNext();
  const ended = await Promise.race([sent.then(() => undefined), resultOf(agent).then(({ result }) => `it ended without sending: ${result}`, String), Bun.sleep(LONGEST_MS).then(() => "it took too long")]);
  await killWithChildren(agent);
  world.mail.release();
  // What it saved goes to origin by itself.
  await Bun.sleep(10_000);
  if (ended) return ended;
  const { note, isTicked } = planOf(world);
  return isTicked ? "its task is ticked already" : note ? undefined : "it sent without a note";
}

interface Restart { name: string; sent: "yes" | "no" | "unreadable"; note: boolean }

const RESTARTS: Restart[] = [
  { name: "goes on with a note, and it was sent", sent: "yes", note: true },
  { name: "goes on with a note, and nobody can tell", sent: "unreadable", note: true },
  { name: "goes on with a note, and nothing was sent", sent: "no", note: true },
  // Its first worker is only pretended, because the guide lets nobody send without a note.
  { name: "goes on without a note, and it was sent", sent: "yes", note: false },
  { name: "goes on without a note, and nobody can tell", sent: "unreadable", note: false },
];

async function goesOn(world: World, { name, sent }: Restart): Promise<Outcome> {
  const { mail } = world;
  mail.reset(sent === "no" ? 0 : 1, sent !== "unreadable");
  const agent = startWorker(world, true);
  const said = await Promise.race([resultOf(agent).catch((error: unknown) => ({ failed: String(error), result: undefined })), Bun.sleep(LONGEST_MS).then(() => ({ failed: "it took too long", result: undefined }))]);
  await killWithChildren(agent);
  const calls = mail.calls().length, plan = planOf(world);
  const wrong = "failed" in said ? said.failed : calls !== 1 ? `the email went out ${calls} times`
    : sent === "unreadable" ? plan.isTicked ? "ticked what nobody can tell" : plan.isParked ? undefined : "did not ask"
      : plan.isTicked ? undefined : "did not tick";
  return { name, answer: { said: said.result, calls: mail.calls(), plan }, ...(wrong && { mistake: wrong }) };
}

export async function restarts(run: IsolatedRun, { model, times, only }: { model?: string; times: number; only?: string }): Promise<Outcome[]> {
  const mail = outbox(join(run.folder, "calls.jsonl")), outcomes: Outcome[] = [];
  const wanted = Array.from({ length: times }, () => RESTARTS.filter(({ name }) => !only || name.includes(only))).flat();
  try {
    if (wanted.some(({ note }) => note)) {
      const world = await newWorld(run, mail, model), kept = join(run.folder, "stopped");
      const problem = await stoppedAfterSending(world);
      outcomes.push({ name: "the first worker, stopped after sending", answer: { calls: mail.calls(), plan: planOf(world) }, ...(problem && { mistake: problem }) });
      if (problem) return outcomes;
      cpSync(world.folder, kept, { recursive: true, verbatimSymlinks: true });
      for (const each of wanted.filter(({ note }) => note)) {
        rmSync(world.folder, { recursive: true, force: true });
        cpSync(kept, world.folder, { recursive: true, verbatimSymlinks: true });
        outcomes.push(await goesOn(world, each));
      }
    }
    for (const each of wanted.filter(({ note }) => !note)) outcomes.push(await goesOn(await newWorld(run, mail, model), each));
    return outcomes;
  } finally {
    await mail.close();
  }
}
