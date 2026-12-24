import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import "../dispatch";
import { crewsCommand } from "../commands/crew/crew-commands";
import { rotateCrew } from "../commands/crew/rotate";
import { waitForCrew } from "../commands/crew/wait-crew";
import { takeTurn } from "../crew/coordinator-turn";
import { workersOfRun } from "../crew/project-crews";
import { claudeChat } from "../runtime/claude/overseer-chat";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";
import { reply } from "./transcript-lines";
import { createTree, type Tree } from "./tree";

// A crew that outgrows two chats of 200K tokens. Everything is real but Claude and Git: the hub, the hooks as Claude starts
// them, the transcripts, and the commands that each chat was told to run.

const ALPHA = ["--spec", "alpha"], WINDOW = 200_000;
const chatId = (n: number) => `dead000${n}-1234-4567-8912-123456789abc`;

let crew: CrewInHub, home: Tree;
beforeEach(async () => {
  crew = await crewInHub();
  home = createTree("two-rotations-");
  // The turn is taken, so no command starts a process that ticks.
  takeTurn(crew.crews.hub, "9.9.9", crew.deps.now().getTime());
  Object.assign(crew.deps, { claudeHome: home.root, chatOf: () => claudeChat(home.root) });
  crew.change({ home: home.root });
});
afterEach(() => { crew.cleanup(); home.cleanup(); });

function chat(session: string) {
  // Claude writes this row by itself, also in a chat that nobody types in.
  const lines = [JSON.stringify({ type: "permission-mode", permissionMode: "acceptEdits", sessionId: session })], file = `projects/-crm/${session}.jsonl`;
  const write = (line: string) => { lines.push(line); home.write(file, lines.join("\n")); };
  const deps = () => ({ ...crew.deps, env: { CLAUDE_CODE_SESSION_ID: session }, liveSessions: () => ({ ok: true as const, value: [liveSession({ sessionId: session, cwd: crew.root, status: "busy" })] }) });
  const type = (...args: string[]) => crewsCommand(crew.root, [...args, ...ALPHA], crew.crews, async () => "", deps());
  const hook = (script: string, event: string, more: object) => {
    const said = Bun.spawnSync(["bun", join(import.meta.dir, "..", "hooks", `${script}.ts`)], { env: { ...process.env, SPEC_HUB: crew.hub.root, TMPDIR: home.root, CLAUDE_CONFIG_DIR: home.root },
      stdin: Buffer.from(JSON.stringify({ session_id: session, hook_event_name: event, cwd: crew.root, transcript_path: join(home.root, file), ...more })) }).stdout.toString();
    return said && JSON.parse(said).hookSpecificOutput.additionalContext as string;
  };
  return {
    session, type,
    // The hook comes first, and only then the app writes the message down.
    says(id: string, text: string) {
      const told = hook("hub-news", "UserPromptSubmit", { prompt: text });
      write(JSON.stringify({ type: "user", uuid: id, origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: text } }));
      return told;
    },
    grows(tokens: number) {
      write(reply(`m${lines.length}`, { read: tokens }));
      return hook("after-step", "PostToolBatch", { context_window: { context_window_size: WINDOW } });
    },
    async note(note: object) {
      const path = join(home.root, "note.json");
      await Bun.write(path, JSON.stringify(note));
      return type("note", "--file", path);
    },
    rotate: (...between: (() => unknown)[]) => rotateCrew(crew.root, ALPHA, crew.crews, deps(), { now: crew.now, sleep: async (ms) => { crew.later(ms / 60_000); await between.shift()?.(); } }),
    wait: () => waitForCrew(crew.root, [...ALPHA, "--timeout", "1m"], crew.crews, { ...deps(), clock: crew.clock, upkeep: () => ({ ok: false, reason: "no origin" }) }),
    tick: () => { Object.assign(crew.deps, deps()); return crew.tick(); },
  };
}

// It does what the briefing tells it, and nobody is there to ask.
async function takesOver(next: ReturnType<typeof chat>) {
  const step = (await next.type("overseer")).split("Next: crew ").at(-1)!;
  expect(await next.type(step.split(" ")[0]!)).toContain("taken over from");
}

test("one crew, three chats: the same worker, the early correction, and a pause that came during the second move", async () => {
  const [one, two, three] = [chat(OWN), chat(chatId(2)), chat(chatId(3))];
  one.says("a1", "Keep both reports private and use the new format");
  one.says("a2", "No: the new format only for the weekly one");
  await one.tick();
  const worker = () => workersOfRun(crew.crews.store.read(), crew.runs()[0]!).map(({ id, session, state, slot }) => ({ id, session, state, slot }));
  const before = worker();
  expect(before).toMatchObject([{ state: "started" }]);
  await one.note({ keep: [{ saidIn: ["a1"], meaning: "Private, new format", forWorkers: true }] , nothingToKeep: ["a2"] });
  await one.note({ keep: [{ saidIn: ["a2"], meaning: "New format for the weekly report alone", forWorkers: true, replaces: ["i1"] }] });

  expect(one.grows(167_000)).toBe("");
  expect(one.grows(169_000)).toContain("crew rotate --spec alpha");
  expect(await one.rotate(() => takesOver(two))).toContain('moved to a new chat, "alpha oversee-crew 2". 1 worker running');
  expect(crew.runs()).toMatchObject([{ state: "running", overseer: two.session }]);
  // It just moved its crew and has nothing to hand off.
  expect(one.grows(190_000)).toBe("");
  await two.tick();

  expect(two.grows(169_000)).toContain("crew rotate --spec alpha");
  const said = await two.rotate(async () => {
    two.says("b1", "Finish this and pause");
    expect(await two.type("pause")).toContain("paused");
    // Meant for the crew, and typed where it began.
    expect(one.says("a3", "Tell me when the weekly one is done")).toContain("Do nothing for it here");
    await takesOver(three);
  });
  expect(said).toContain('moved to a new chat, "alpha oversee-crew 3"');
  expect(crew.runs()).toMatchObject([{ state: "paused", overseer: three.session }]);
  expect(worker()).toEqual(before);

  const briefing = await three.type("overseer");
  expect(briefing).toContain("No: the new format only for the weekly one");
  expect(briefing).toContain("Replaces i1");
  expect(briefing).toContain("Finish this and pause");
  expect(briefing).toContain("Tell me when the weekly one is done");
  expect(await three.tick()).toContain("A person wrote in an earlier chat of the alpha crew");
  expect(worker()).toEqual(before);

  // From here on the first chat wakes the third one, not the second.
  one.says("a4", "And keep it short");
  expect(await two.wait()).toContain("you direct no crew");
  expect(await three.wait()).toContain("A person wrote in an earlier chat of the alpha crew");
});
