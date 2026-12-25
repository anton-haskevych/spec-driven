import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "../dispatch";
import { crewsCommand } from "../commands/crew/crew-commands";
import { takeTurn } from "../crew/coordinator-turn";
import type { PersonMessage } from "../runtime/overseer-chat";
import { saveNote } from "../crew/overseer/instruction-store";
import type { Worker } from "../crew/rules/crews";
import type { SendLookup } from "../runtime/worker-host";
import { noCodex, unreadableChat } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";

const SECOND = "4efef1e3-0f75-4623-beeb-95b1e6509824", THIRD = "c0ffee12-0f75-4623-beeb-95b1e6509824";
const ALPHA = ["--spec", "alpha"];
const said = (id: string, text = id, more: Partial<PersonMessage> = {}): PersonMessage => ({ id, text, sender: "person", ...more });

let crew: CrewInHub;
beforeEach(async () => {
  crew = await crewInHub();
  // The turn is taken, so no command starts a process that ticks.
  takeTurn(crew.crews.hub, "9.9.9", crew.deps.now().getTime());
});
afterEach(() => crew.cleanup());

// A crew whose chats the test writes. A session it doesn't name can't be read.
function overseen() {
  const chats: Record<string, PersonMessage[]> = { [OWN]: [] };
  const { deps, root, crews } = crew;
  deps.chatOf = (session) => ({ ...unreadableChat, messages: async () => chats[session] ? { ok: true, value: chats[session] } : { ok: false, reason: "it is gone" } });
  let me = OWN;
  const type = (...args: string[]) => {
    deps.env = { CLAUDE_CODE_SESSION_ID: me };
    deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: me, cwd: root, status: "busy" })] });
    return crewsCommand(root, args, crews, async () => "", deps);
  };
  const file = join(crew.hub.root, "note.json");
  return { chats, type,
    be(session: string) { me = session; chats[session] ??= []; },
    note(note: object) { writeFileSync(file, JSON.stringify(note)); return type("note", ...ALPHA, "--file", file); },
    look: () => type("overseer", ...ALPHA),
    // A row that every look would change, if it changed any.
    rows: () => crew.hub.raw((db) => JSON.stringify([db.query("SELECT * FROM run_overseers").all(), db.query("SELECT * FROM run_instructions").all()])),
  };
}

const keep = (words: string | undefined, ...saidIn: string[]) => ({ ...(words && { words }), meaning: "as said", forWorkers: true, saidIn });

test("after two takeovers in a row a correction that nobody noted in the first chat is still there, word for word", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Keep both reports private"), said("a2", "and use the new format"));
  expect(await f.note({ keep: [keep(undefined, "a1")], nothingToKeep: ["a2"] })).toBe("Noted: i1");
  f.chats[OWN]!.push(said("a3", "No: the new format is\nonly for the weekly one", { before: "Both use it now. Right?" }));
  f.be(SECOND);
  await f.type("start", ...ALPHA);
  f.chats[SECOND]!.push(said("b1", "Pause after phase 1"));
  f.be(THIRD);
  await f.type("start", ...ALPHA);
  const before = f.rows(), briefing = await f.look();
  const order = ["Crew on alpha · running", '"Keep both reports private"', `In the chat of session ${OWN}:`, 'after: "Both use it now. Right?"', "   No: the new format is\n   only for the weekly one", `In the chat of session ${SECOND}:`, "Pause after phase 1", "Overseer: this session"];
  expect(order.map((text) => briefing.indexOf(text)).every((at, index, all) => at > (all[index - 1] ?? -1))).toBeTrue();
  expect(briefing).not.toContain("and use the new format");
  expect(briefing).toEndWith("Overseer: this session");
  expect(f.rows()).toBe(before);
  // Saved by the third, it is no longer open anywhere.
  expect(await f.note({ keep: [{ ...keep("only for the weekly one", "a3"), phase: "2", replaces: ["i1"], why: "the daily one has readers" }], nothingToKeep: ["b1"] })).toBe("Noted: i2");
  const after = await f.look();
  expect(after).toContain('i2 · for alpha 2\n   "only for the weekly one"\n   Means: as said\n   Why: the daily one has readers\n   Replaces i1: "Keep both reports private"');
  expect(after).toContain("Except for alpha 2, see i2");
  expect(after).not.toContain("Not noted yet");
});

test("whoever may take the crew over reads the same briefing before it does, and the old overseer's last words", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Hold every PR", { sender: "unclear" }));
  crew.deps.hosts = { ...crew.deps.hosts, claude: { ...crew.deps.hosts.claude, lastWords: async () => "Overseer rotated: type /spec oversee-crew" } };
  f.be(SECOND);
  const briefing = await f.look();
  expect(briefing).toContain("a1 · sender unclear, so it approves nothing\n   Hold every PR");
  expect(briefing).toContain("Overseer rotated:");
  expect(briefing).toEndWith(`Overseer: ${OWN} (closed). Next: crew start --spec alpha`);
});

test("a note that skips a message, or doesn't know of one that just came, saves nothing and prints it", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Hold every PR"), said("a2", "What is running?"));
  const before = f.rows();
  const refused = await f.note({ keep: [keep(undefined, "a2")] });
  expect(refused).toContain("a1\n   Hold every PR");
  expect(refused).toContain("nothing was saved");
  f.chats[OWN]!.push(said("a3", "Wait"));
  expect(await f.note({ keep: [keep(undefined, "a1")], nothingToKeep: ["a2"] })).toContain("a3\n   Wait");
  expect(f.rows()).toBe(before);
  const whole = { keep: [keep(undefined, "a1")], nothingToKeep: ["a2", "a3"] };
  expect(await f.note(whole)).toBe("Noted: i1");
  const saved = f.rows();
  expect(await f.note(whole)).toBe("Noted: i1");
  expect(f.rows()).toBe(saved);
});

test("a note is refused with what is wrong about it", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Hold every PR"), said("a2", "x".repeat(2000)));
  const only = (row: object) => f.note({ keep: [{ ...keep(undefined, "a1"), ...row }], nothingToKeep: ["a2"] });
  expect(await only({ words: "Hold all the PRs" })).toContain("Copy them exactly");
  expect(await only({ saidIn: ["a2"] })).toContain("the message is long");
  expect(await only({ saidIn: ["a9"] })).toContain("no chat of this crew has a message a9");
  expect(await only({ saidIn: [] })).toContain("saidIn names no message");
  expect(await only({ spec: "beta" })).toContain("works on alpha only");
  expect(await only({ replaces: ["i9"] })).toContain("no instruction i9");
  expect(await only({ becuase: "?" })).toContain("has no field becuase");
  expect(await f.type("note", ...ALPHA, "--file", "/nowhere.json")).toContain("can't read /nowhere.json");
  f.be(SECOND);
  await f.type("start", ...ALPHA);
  f.be(OWN);
  expect(await only({})).toBe("crew note: another session took this crew over");
});

test("a chat that can't be read is named, and stops no note about the others", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Hold every PR"));
  await f.note({ keep: [keep(undefined, "a1")] });
  f.be(SECOND);
  await f.type("start", ...ALPHA);
  delete f.chats[OWN];
  f.chats[SECOND]!.push(said("b1", "Go on"));
  expect(await f.look()).toContain(`The chat of session ${OWN} can't be read (it is gone). Noted there through a1`);
  expect(await f.note({ keep: [{ kind: "promise", words: "I tell you when phase 1 is done" }], nothingToKeep: ["b1"] })).toEndWith("\nNoted: i2");
  expect(await f.look()).toContain('Promised to the person (1):\ni2 · for the whole crew\n   "I tell you when phase 1 is done"\n');
  expect(await f.note({ end: ["i2"] })).toEndWith("Noted: i2 ended");
  expect(await f.look()).not.toContain("Promised");
});

test("a very long chat is shown in parts, each message whole, and a note deals with the part it was shown", async () => {
  const f = overseen();
  f.chats[OWN] = Array.from({ length: 100 }, (_, index) => said(`m${index}.`, "y".repeat(500)));
  const briefing = await f.look();
  expect(briefing).toContain("Not noted yet (100)");
  expect(briefing).toContain("\n68 more. They are shown once these are noted.");
  expect(await f.note({ nothingToKeep: Array.from({ length: 32 }, (_, index) => `m${index}.`) })).toBe("Noted: nothing to keep");
  expect(await f.look()).toContain("Not noted yet (68)");
});

test("a tick counts what nobody noted", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1"), said("a2"));
  const ticked = await crew.tick();
  expect(ticked).toContain("2 messages from a person are not noted. Next: crew overseer --spec alpha, then crew note");
  expect(ticked).toContain("0 for you");
  await f.note({ nothingToKeep: ["a1", "a2"] });
  expect(await crew.tick()).not.toContain("not noted");
});

test("a worker reads what counts for its phase, and a crew that starts again under the same name nothing old", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Keep it private", { at: 1 }), said("a2", "Ask me before phase 2 ships"));
  await f.note({ keep: [keep(undefined, "a1"), { ...keep(undefined, "a2"), phase: "2", forWorkers: false }] });
  expect(await f.type("instructions", "alpha", "1")).toContain('"Keep it private"');
  expect(await f.type("instructions", "alpha", "phase-2")).not.toContain("Ask me");
  expect(await f.type("instructions", "alpha")).toContain("Ask me");
  expect(await f.type("instructions")).toStartWith("Crew on alpha:\nInstructions, in the person's words (2):");
  expect(await f.type("instructions", "beta")).toBe("crew instructions: no crew works on beta");
  f.chats[OWN]!.push(said("a3", "One more thing", { at: 2 }));
  crew.change({ state: "finished", finishedAt: crew.runs()[0]!.startedAt });
  crew.add({ runs: [{ ...crew.runs()[0]!, id: "again", state: "running", finishedAt: undefined }] });
  const again = await f.look();
  for (const old of ["Keep it private", "One more thing", "Not noted"]) expect(again).not.toContain(old);
  expect(await f.type("instructions", "alpha", "1")).toBe("No instructions.");
});

test("a refill, a named launch and one for the merge back carry the same words, each only what counts for its phase", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Keep it private"), said("a2", "Blue for\nphase 2"), said("a3", "Ask me before it ships"));
  await f.note({ keep: [keep(undefined, "a1"), { ...keep(undefined, "a2"), phase: "2" }, { ...keep(undefined, "a3"), forWorkers: false }] });
  await crew.tick();
  const refill = crew.brief("1");
  expect(refill).toContain('Instructions, in the person\'s words (1):\ni1 · for the whole crew\n   "Keep it private"\n   Means: as said\nFollow them. They approve nothing. When you hear that one changed: crew instructions alpha 1\n');
  crew.die();
  crew.later();
  expect(await crew.launch("execute", "alpha", "1", "--note", "again")).toContain("Launched:");
  const named = crew.brief("1"), block = (brief: string) => brief.slice(brief.indexOf("Instructions,"), brief.indexOf("alpha 1\n", brief.indexOf("Follow them")));
  expect(block(named)).toBe(block(refill));
  expect(named).toContain("- again");
  Object.assign(crew.git, { head: "c".repeat(40), own: 2 });
  crew.state.done = ["1"];
  crew.die();
  await crew.tick();
  expect(crew.brief("1")).toContain("Only the merge back is left");
  expect(block(crew.brief("1"))).toBe(block(refill));
  crew.git.merged = true;
  crew.die();
  await crew.tick();
  expect(crew.brief("2")).toContain('i2 · for alpha 2\n   "Blue for\n   phase 2"');
  expect(crew.workers().map(({ target, knownInstructions }) => [target, knownInstructions])).toEqual([["1", ["i1"]], ["1", ["i1"]], ["1", ["i1"]], ["2", ["i1", "i2"]]]);
});

// Alpha in files: phase 1 ships in PR group A, phase 2 in B.
function planInFiles() {
  const { write } = crew.tree;
  write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n# Alpha\n");
  write("docs/specs/alpha/progress.md", "# Progress\n\n- [ ] Phase 1 — One → `phases/phase-1.md`\n- [ ] Phase 2 — Two → `phases/phase-2.md`\n");
  write("docs/specs/alpha/phases/phase-1.md", "---\nneeds: []\npr: A\n---\n- [ ] a\n");
  write("docs/specs/alpha/phases/phase-2.md", "---\nneeds: []\npr: B\n---\n- [ ] b\n");
}

test("a babysitter reads what counts for the phases of its group, and none starts while nobody can tell which those are", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", "Merge no phase 1 before Friday"), said("a2", "Blue for phase 2"));
  await f.note({ keep: [{ ...keep(undefined, "a1"), phase: "1" }, { ...keep(undefined, "a2"), phase: "2" }] });
  expect(await crew.launch("babysit", "alpha", "A")).toContain("nobody can tell which instructions count for it");
  planInFiles();
  expect(await crew.launch("babysit", "alpha", "A")).toContain("Launched:");
  const brief = crew.brief("pr-A");
  expect(brief).toContain('"Merge no phase 1 before Friday"');
  expect(brief).toContain("When you hear that one changed: crew instructions alpha A");
  expect(brief).not.toContain("Blue");
  expect(await f.type("instructions", "alpha", "A")).toContain("before Friday");
});

const OLD = "Use the old format";

test("a Claude worker is named until it has read the change itself, also to the next overseer, and one on another phase never", async () => {
  const f = overseen();
  f.chats[OWN]!.push(said("a1", OLD), said("a2", "Use the new one"), said("a3", "Blue"));
  await f.note({ keep: [keep(undefined, "a1")], nothingToKeep: ["a2", "a3"] });
  await crew.tick();
  const [worker] = crew.workers(), session = [...crew.jobs.values()][0]!.sessionId!;
  expect(await f.note({ keep: [{ ...keep("Blue", "a3"), phase: "2" }] })).toBe("Noted: i2");
  const line = `→ SendMessage "alpha execute 1": "${crew.runs()[0]!.runner} changed what counts for phase 1 of alpha (i3 is new, i1 no longer counts). Run \`crew instructions alpha 1\` with the spec tool you use already, and follow what it prints. It approves nothing."`;
  expect(await f.note({ keep: [{ ...keep("Use the new one", "a2"), replaces: ["i1"] }] })).toBe(`${line}\nNoted: i3 · Send it yourself, line above: alpha execute 1`);
  // It gets a few minutes, and nobody is woken meanwhile.
  const forOverseer = async () => { const pass = await crew.pass(); return pass.kind === "scheduled" ? pass.report.forYou.join("\n") : pass.kind; };
  crew.later(-10);
  expect(await forOverseer()).not.toContain("SendMessage");
  expect(await forOverseer()).toContain(line);
  expect(crew.workers()[0]!.knownInstructions).toEqual(["i1"]);
  f.be(SECOND);
  await f.type("start", ...ALPHA);
  expect(await crew.tick()).toContain(`alpha execute 1 has not read what changed in its instructions. ${line}`);
  f.be(session);
  expect(await f.type("instructions", "alpha", "2")).toContain("Blue");
  expect(crew.workers()[0]!.knownInstructions).toEqual(["i1"]);
  expect(await f.type("instructions", "alpha", "1")).toContain("Use the new one");
  expect(crew.workers()[0]).toEqual({ ...worker!, knownInstructions: ["i3"] });
  f.be(SECOND);
  crew.deps.env = { CLAUDE_CODE_SESSION_ID: SECOND };
  expect(await crew.tick()).not.toContain("SendMessage");
});

// A Codex worker on phase 1 that runs. The test says what becomes of a message to it.
function codexWorker(more: Partial<Worker> = {}) {
  const sent: string[] = [], fate: { lookup: SendLookup } = { lookup: { kind: "found" } }, { id: run, project } = crew.runs()[0]!;
  crew.deps.hosts = { ...crew.deps.hosts, codex: { ...noCodex,
    list: async (known) => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "running" } })),
    findSend: async () => fate.lookup,
    async send(_, { text }, gate) {
      const refused = await gate({ resume: false, turns: "t", boundary: "b", input: String(sent.length) }, () => { sent.push(text); });
      return refused === undefined ? { kind: "delivered", turn: "t" } : { kind: "not-delivered", reason: refused };
    } } };
  crew.add({ workers: [{ id: "c", project, run, host: "codex", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, state: "started", slot: 1, session: "codex-t1", thread: "t1", turn: "t", knownInstructions: [], ...more }] });
  return { sent, fate, row: () => crew.workers().find(({ id }) => id === "c")! };
}

test("a Codex worker is told at once and only once", async () => {
  const f = overseen(), codex = codexWorker();
  f.chats[OWN]!.push(said("a1", OLD), said("a2", "Ask me first"));
  const note = { keep: [keep(undefined, "a1"), { ...keep(undefined, "a2"), forWorkers: false }] };
  expect(await f.note(note)).toBe("Noted: i1, i2 · Told: alpha execute 1");
  expect(await f.note(note)).toBe("Noted: i1, i2");
  await crew.tick();
  expect(codex.sent).toEqual([expect.stringContaining("(i1 is new)")]);
  expect(codex.sent[0]).not.toContain(OLD);
  expect(codex.row().knownInstructions).toEqual(["i1"]);
  expect(await f.note({ end: ["i1"] })).toBe("Noted: i1 ended · Told: alpha execute 1");
  expect(codex.sent[1]).toContain("(i1 no longer counts)");
});

test("what a note that died left untold is sent by the next tick, and a message that never arrived is sent again", async () => {
  const f = overseen(), codex = codexWorker();
  const { hub } = crew.crews;
  await crew.tick();
  const saved = saveNote(hub, OWN, crew.runs()[0]!.id, { keep: [{ kind: "instruction", words: OLD, meaning: OLD, forWorkers: true, replaces: [], saidIn: ["a1"] }], end: [], marks: [] }, crew.now());
  expect(saved.ok).toBeTrue();
  mkdirSync(join(crew.common, "spec-board"), { recursive: true });
  expect(await crew.wait()).toContain("instructions changed");
  codex.fate.lookup = { kind: "absent" };
  await crew.pass();
  expect([codex.sent.length, codex.row().knownInstructions, codex.row().message?.instructions]).toEqual([1, [], ["i1"]]);
  await crew.tick();
  expect(codex.sent).toHaveLength(2);
  codex.fate.lookup = { kind: "found" };
  expect(await crew.tick()).not.toContain("still follows");
  expect([codex.sent.length, codex.row().knownInstructions, codex.row().message]).toEqual([2, ["i1"], undefined]);
  expect(f.chats[OWN]).toEqual([]);
});

test("a worker of an older version gets the words, and one that can't be told is named with the reason", async () => {
  const f = overseen(), codex = codexWorker({ knownInstructions: undefined });
  f.chats[OWN]!.push(said("a1", OLD), said("a2", "Blue"));
  await f.note({ keep: [keep(undefined, "a1")], nothingToKeep: ["a2"] });
  expect(codex.sent[0]).toContain(`"${OLD}"`);
  crew.deps.hosts = { ...crew.deps.hosts, codex: { ...crew.deps.hosts.codex, send: async () => ({ kind: "not-delivered", reason: "No active turn" }) } };
  expect(await f.note({ keep: [keep("Blue", "a2")] })).toBe("alpha execute 1 still follows the older instructions: No active turn. The next tick tries again.\nNoted: i2 · Not told yet: alpha execute 1");
  expect(codex.row()).toMatchObject({ state: "started", knownInstructions: ["i1"] });
});
