import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import "../dispatch";
import { crewsCommand } from "../commands/crew/crew-commands";
import { waitForCrew } from "../commands/crew/wait-crew";
import { takeTurn } from "../crew/coordinator-turn";
import { crewsOfChat } from "../crew/overseer/crews-of-chat";
import { answerInOldChat } from "../hooks/old-chat";
import { isPersonsMessage } from "../runtime/claude/prompt-sender";
import type { PersonMessage } from "../runtime/overseer-chat";
import type { LiveSession } from "../sessions/live";
import { unreadableChat } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";
import { valueOf } from "./hub-fixture";

const NEXT = "dead0002-1234-4567-8912-123456789abc", THIRD = "c0ffee12-0f75-4623-beeb-95b1e6509824", TITLE = "alpha oversee-crew 2";
const RUNS_IN = `This crew runs in "${TITLE}" now.`, PASSED = `${RUNS_IN} I passed your message on.`, LATER = `${RUNS_IN} It reads your message when you open it: claude attach dead0002`;
const HEARD = "A person wrote in an earlier chat of the alpha crew.";

let crew: CrewInHub;
const chats: Record<string, PersonMessage[]> = {};
beforeEach(async () => {
  crew = await crewInHub();
  takeTurn(crew.crews.hub, "9.9.9", crew.deps.now().getTime());
  for (const session of [OWN, NEXT, THIRD]) chats[session] = [];
  crew.deps.chatOf = (session) => ({ ...unreadableChat, messages: async () => ({ ok: true, value: chats[session] ?? [] }), show: async (id) => ({ command: `claude attach ${id.split("-")[0]}` }) });
  await crew.tick();
  await moveTo(NEXT);
});
afterEach(() => crew.cleanup());

// The first thing a new overseer does is a tick.
async function moveTo(session: string) {
  crew.change({ overseer: session });
  crew.deps.env = { CLAUDE_CODE_SESSION_ID: session };
  crew.deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: session, cwd: crew.root, status: "busy" })] });
  return crew.tick();
}

const open = (status: LiveSession["status"] = "busy") => [liveSession({ sessionId: NEXT, name: TITLE, status })];

// What the first chat of the crew is told when a person typed there.
const typedInFirst = (sessions: LiveSession[] | undefined, more: { cantWrite?: true; tool?: "send_message_to_thread" } = {}) =>
  answerInOldChat(crew.crews.hub, valueOf(crewsOfChat(crew.crews.hub, OWN)).left, {
    sessions: async () => sessions ? { ok: true, value: sessions } : { ok: false, reason: "no list" }, chatOf: crew.deps.chatOf, tool: "SendMessage", ...(more.tool && { tool: more.tool }), ...(more.cantWrite && { keep: () => ({ ok: false as const, reason: "the hub is busy" }) }) });

const waitsFor = (between: (() => unknown)[] = [], ...flags: string[]) => {
  const { clock } = crew;
  return waitForCrew(crew.root, ["--spec", "alpha", "--timeout", "1m", ...flags], crew.crews, { ...crew.deps, upkeep: () => ({ ok: false, reason: "no origin" }), clock: { now: clock.now, sleep: async (ms: number) => { await between.shift()?.(); await clock.sleep(ms); } } });
};

test("the overseer waits: its wait ends for the message, and the old chat says that it was passed on", async () => {
  let said = "";
  const heard = await waitsFor([() => {}, async () => { said = await typedInFirst(open("shell")); }]);
  expect(said).toContain(PASSED);
  expect(said).not.toContain("SendMessage");
  expect(heard).toStartWith(HEARD);
  expect(heard).toContain("crew overseer --spec alpha");
});

test.each(["busy", "idle"] as const)("the overseer is %s without a wait: the old chat sends it one line first, and only then says so", async (status) => {
  const said = await typedInFirst(open(status));
  expect(said).toContain(`SendMessage to "${TITLE}"`);
  expect(said).toContain(`"${HEARD}`);
  expect(said.indexOf("SendMessage")).toBeLessThan(said.indexOf(PASSED));
  expect(said).toContain(LATER);
});

test("an old Codex chat of a crew that Claude runs now can't write to it, so it promises only what a running wait does", async () => {
  let said = "";
  await waitsFor([() => {}, async () => { said = await typedInFirst(open(), { tool: "send_message_to_thread" }); }]);
  expect(said).toContain(PASSED);
  said = await typedInFirst(open(), { tool: "send_message_to_thread" });
  expect(said).toContain(LATER);
  expect(said).not.toContain("SendMessage");
});

test("an old Codex chat writes to an overseer in Codex by its thread, and says that it passed the message on only when that worked", async () => {
  crew.change({ overseer: "codex-t2" });
  const said = await typedInFirst([], { tool: "send_message_to_thread" });
  expect(said).toContain(`first send_message_to_thread to "t2"`);
  expect(said.indexOf("When it was sent")).toBeLessThan(said.indexOf("When it could not be sent"));
  // Claude's chats have no way into Codex.
  expect(await typedInFirst([])).not.toContain("send");
});

test("nobody can reach the overseer: the old chat promises nothing, also when a wait of a dead one is left", async () => {
  for (const sessions of [[], undefined, [liveSession({ sessionId: "other", name: TITLE })]]) {
    const said = await typedInFirst(sessions);
    expect(said).toContain(LATER.replace(`"${TITLE}"`, "session dead0002"));
    expect(said).not.toContain("passed");
  }
  let orphaned = "";
  await waitsFor([async () => { orphaned = await typedInFirst([]); }]);
  expect(orphaned).not.toContain("passed");
});

test("the hub can't save it: a running wait hears nothing then, so the message is sent", async () => {
  let said = "";
  expect(await waitsFor([async () => { said = await typedInFirst(open("shell"), { cantWrite: true }); }])).toStartWith("heartbeat");
  expect(said).toContain("SendMessage to");
});

test("it stays with the crew until it was dealt with: after a wait nobody read, a message that comes late and another move", async () => {
  await typedInFirst(open());
  expect(await waitsFor()).toStartWith(HEARD);
  // The app writes the message down after its hook.
  chats[OWN]!.push({ id: "a1", text: "Pause after phase 1", sender: "person" });
  const first = await moveTo(THIRD);
  expect(first).toContain(HEARD);
  expect(first).toContain("1 message from a person is not noted");
  // It isn't gone with that either: the person goes on in the old chat.
  await typedInFirst(open());
  expect(await waitsFor()).toStartWith(HEARD);
  const type = (...args: string[]) => crewsCommand(crew.root, [...args, "--spec", "alpha"], crew.crews, async () => "", crew.deps);
  expect(await type("overseer")).toContain("Pause after phase 1");
  const file = join(crew.hub.root, "note.json");
  await Bun.write(file, JSON.stringify({ nothingToKeep: ["a1"] }));
  expect(await type("note", "--file", file)).toStartWith("Noted:");
  expect(await waitsFor()).toStartWith("heartbeat");
});

test("a tick says it once", async () => {
  await typedInFirst(open());
  expect(await crew.tick()).toContain(HEARD);
  expect(await crew.tick()).not.toContain(HEARD);
});

test("only what a person typed for the crew counts", () => {
  for (const [prompt, counts] of [
    ["Keep both private", true], ["yes, 2", true], ["/Users/anton/a.png what is this?", true], ["\n  Pause", true],
    ["<task-notification>\n<task-id>b1</task-id>\n</task-notification>", false], ['<cross-session-message from="uds:/tmp/a.sock">\nhello\n</cross-session-message>', false],
    ["Another Claude session sent a message:\n<cross-session-message from=\"a\">", false],
    ["/spec oversee-crew alpha", false], ["/spec-driven:spec status", false], ["/compact", false], ["", false], [undefined, false],
  ] as const) expect(isPersonsMessage(prompt), String(prompt)).toBe(counts);
});

test("the real prompt hook: a person is answered, the end of the chat's own wait is not, and their words are nowhere in the hub", () => {
  const hook = (prompt: string, session = OWN) => Bun.spawnSync(["bun", join(import.meta.dir, "..", "hooks", "hub-news.ts")], {
    stdin: Buffer.from(JSON.stringify({ session_id: session, hook_event_name: "UserPromptSubmit", cwd: crew.root, transcript_path: "/gone", prompt })), env: { ...process.env, SPEC_HUB: crew.hub.root } }).stdout.toString();
  expect(hook("<task-notification>\n<status>completed</status>\n</task-notification>")).toBe("");
  expect(hook("Keep it private", "a-worker")).toBe("");
  expect(hook("Keep it private", NEXT)).toBe("");
  const kept = () => crew.hub.raw((db) => JSON.stringify([db.query("SELECT unsaid FROM run_notes").all(), db.query("SELECT * FROM events").all()]));
  expect(kept()).not.toContain("earlier chat");
  const said = JSON.parse(hook("Keep the zebra report private")).hookSpecificOutput;
  expect(said).toEqual({ hookEventName: "UserPromptSubmit", additionalContext: expect.stringMatching(/It reads your message when you open it: .*claude attach dead0002"$/) });
  expect(kept()).toContain("earlier chat");
  expect(kept() + JSON.stringify(said)).not.toContain("zebra");
});
