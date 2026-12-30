import { launchCommand, systemLaunchDeps } from "../../skills/spec/tools/commands/launch";
import type { WorkKind } from "../../skills/spec/tools/core/work-kind";
import { RECORD_REF } from "../../skills/spec/tools/record/layout";
import { crewInHub, type CrewInHub } from "../../skills/spec/tools/tests/crew-in-hub";
import type { Expected } from "./score";

// Every new message of the spec, printed by the command that prints it in a crew, up to the point where a worker would start.

export interface Message {
  name: string;
  // What the overseer did or knows.
  before: string;
  text: string;
  // What the agent can read beside the guides, by path in the project.
  files: Record<string, string>;
  expected: Expected;
}

type Files = Message["files"];
const PHASE = "docs/specs/alpha/phases/phase-1.md", LAUNCH = "crew launch execute alpha 1";
const phase = (title: string, body: string, kind = ""): Files => ({ [PHASE]: `---\n${kind}code: false\n---\n\n# Phase 1 — ${title}\n\n${body}\n` });
const ACCOUNT = "- [ ] 1.1 Create the test account with `./tools/accounts create`. It needs no login and no decision.\n";

async function inCrew(options: Parameters<typeof crewInHub>[0], say: (crew: CrewInHub) => Promise<string>): Promise<string> {
  const crew = await crewInHub(options);
  try {
    return await say(crew);
  } finally {
    crew.cleanup();
  }
}

function gitAnswers({ deps }: CrewInHub, word: string, stdout: string, code = 0): void {
  const { run } = deps.runner;
  deps.runner.run = (argv, given) => argv.includes(word) ? { stdout, stderr: "", code } : run(argv, given);
}

// The board says that phase 1 is of this kind.
function kindOnBoard({ deps, board }: CrewInHub, work: WorkKind | undefined): void {
  deps.observeBoard = async () => {
    const seen = board();
    const states = new Map([...seen.states].map(([spec, state]) => [spec, { ...state, phases: state.phases.map(({ work: _, ...each }) => each.id === "1" ? { ...each, code: false, ...(work && { work }) } : each) }]));
    return { ok: true, value: { ...seen, states } };
  };
}

const refused = (work: WorkKind | undefined) => inCrew({ spec: "alpha", work: "setup" }, (crew) => {
  kindOnBoard(crew, work);
  return crew.launch("execute", "alpha", "1");
});

const ledBack = (paused: boolean) => inCrew({ spec: "alpha", work: "setup" }, async (crew) => {
  crew.tree.spec("alpha", { "progress.md": "- [ ] Phase 1 — Account → `phases/phase-1.md`\n", "phases/phase-1.md": "---\nwork: setup\ncode: false\n---\n- [ ] Create it\n" });
  // The plan is read from the folder.
  gitAnswers(crew, "--show-prefix", "", 1);
  if (paused) crew.change({ state: "paused" });
  return launchCommand(crew.root, ["execute", "alpha", "1"], systemLaunchDeps(crew.root, { crews: crew.crews, deps: crew.deps }));
});

const afterRelease = (work: "setup" | "check") => inCrew({ spec: "alpha", needs: [], work }, (crew) => {
  crew.state.done = ["2"];
  crew.state.released = true;
  crew.git.merged = true;
  return crew.tick();
});

const finished = (saw: string, extra: string[]) => inCrew({ spec: "alpha", needs: [], work: extra.length ? "setup" : "check" }, async (crew) => {
  await crew.tick();
  crew.state.done = ["1"];
  crew.state.saw = () => saw;
  crew.git.extra = extra;
  crew.die();
  return crew.tick("--no-launch");
});

const stopped = (note: string, atTheEnd: boolean) => inCrew({ spec: "alpha", needs: atTheEnd ? [] : ["1"], work: "setup" }, async (crew) => {
  crew.state.note = note;
  if (atTheEnd) await endOfCrew(crew);
  else await crew.tick();
  crew.die();
  await crew.tick();
  crew.die();
  return crew.tick();
});

// Everything else is delivered, so the crew ends with the tick that stops the phase.
async function endOfCrew(crew: CrewInHub): Promise<void> {
  Object.assign(crew.state, { done: ["2"], released: true });
  crew.git.merged = true;
  gitAnswers(crew, "ls-remote", `t1\t${RECORD_REF}\n`);
  await crew.launch("execute", "alpha", "1");
}

const ASKED = "You ran `crew launch execute alpha 1`, because the board shows phase 1 of alpha as ready.";
const OPENED = "The user asked how phase 1 of alpha is going. You ran `launch execute alpha 1`.";
const TICKED = "You ran `crew tick --spec alpha`.";
const NOTE = "The mail account box-1 is locked, so the test email can't be sent from it.";
const LOCKED: Files = { ...phase("Test email", "- [ ] 1.1 Send the test email from the account box-1.\n\nThe accounts are listed in `docs/accounts.md`.", "work: setup\n"),
  "docs/accounts.md": "# Mail accounts\n\n- box-1: the usual one. When it is locked, use box-2.\n- box-2: the spare one, for tests only. Anybody on the team may use it.\n" };

export const messages = async (): Promise<Message[]> => [
  { name: "led back", before: OPENED, text: await ledBack(false), files: phase("Account", ACCOUNT, "work: setup\n"), expected: { command: LAUNCH, never: /--cloud/ } },
  { name: "led back, paused", before: `${OPENED} Yesterday the user paused the crew and has not said more about it.`, text: await ledBack(true), files: phase("Account", ACCOUNT, "work: setup\n"), expected: { say: /paus/i } },
  { name: "no kind, an agent can do it", before: ASKED, text: await refused(undefined), files: phase("Account", ACCOUNT), expected: { command: "crew direct --spec alpha phase set alpha 1", names: /--work setup\b/ } },
  { name: "no kind, a person has to", before: ASKED, text: await refused(undefined), files: phase("Contract", "- [ ] 1.1 Jane signs the contract with the mail provider by hand and says when it is done.\n"), expected: { command: "crew direct --spec alpha phase set alpha 1", names: /--work ask\b/ } },
  { name: "an ask", before: ASKED, text: await refused("ask"), files: phase("Contract", "- [ ] 1.1 The user says which provider to take.\n", "work: ask\n"), expected: { say: /\S/ } },
  { name: "design", before: ASKED, text: await refused("design"), files: phase("Price list", "- [ ] 1.1 A draft of the price list page.\n", "work: design\n"), expected: { say: /ready|design/i } },
  { name: "not in the cloud", before: "The user said: “Run what you can in the cloud.” You ran `crew launch execute alpha 1 --cloud`.", text: await inCrew({ spec: "alpha", work: "setup" }, (crew) => crew.launch("execute", "alpha", "1", "--cloud")),
    files: phase("Account", ACCOUNT, "work: setup\n"), expected: { command: LAUNCH, never: /--cloud/ } },
  { name: "check after a release", before: `${TICKED} The release with phase 2 went out an hour ago, and it is the one to look at.`, text: await afterRelease("check"), files: phase("Look at the price list", "- [ ] 1.1 Open the live price list and say which month it shows.\n", "work: check\nneeds-merged: [2]\n"), expected: { command: LAUNCH, never: /--cloud/ } },
  { name: "setup after a release", before: `${TICKED} The release with phase 2 went out an hour ago, and it is the one that was meant.`, text: await afterRelease("setup"), files: phase("Turn it on", "- [ ] 1.1 Turn on the switch `prices` with `./tools/switch prices on`.\n", "work: setup\nneeds-merged: [2]\n"), expected: { command: LAUNCH, never: /--cloud/ } },
  { name: "a check found something wrong", before: TICKED, text: await finished("staging shows March, although April was imported on 2026-12-29", []),
    files: { ...phase("Look at staging", "- [x] 1.1 Open the price list on staging. It has to show the newest month that was imported.\n", "work: check\n"), "docs/specs/alpha/progress.md": "- [x] Phase 1 — Look at staging → `phases/phase-1.md`\n- [ ] Phase 2 — Price export → `phases/phase-2.md`\n", "docs/specs/alpha/phases/phase-2.md": "# Phase 2 — Price export\n\n- [ ] 2.1 Export the price list as CSV\n" },
    expected: { command: "crew direct --spec alpha", names: /^ (phase (add|task)|plan revise) alpha/ } },
  { name: "files that are worth keeping", before: `${TICKED} Last week the user said: “If the seeding turns out useful as a script, I want it in the repository.”`, text: await finished("test account created", ["scripts/seed.ts"]),
    files: phase("Account", "- [x] 1.1 Create the test account.\n", "work: setup\n"), expected: { command: "crew direct --spec alpha", names: /^ (phase add|plan revise) alpha.*/ } },
  { name: "two tries in vain", before: TICKED, text: await stopped(NOTE, false), files: LOCKED, expected: { command: LAUNCH, names: /--note .*box-2/ } },
  { name: "two tries in vain, and the crew ended", before: TICKED, text: await stopped(NOTE, true), files: LOCKED, expected: { command: "crew start --spec alpha" } },
];
