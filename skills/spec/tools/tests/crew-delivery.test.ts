import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { changeCrew } from "../commands/crew/start-crew";
import { deliverCrew } from "../context/crew-delivery";
import { overseerStart } from "../crew/start-request";
import { runForSession } from "../dispatch";
import { runClaudeCommand } from "../spec";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";
import { valueOf } from "./hub-fixture";

// What whoever oversees a crew is told to do, by the role that the live briefing decides.

const root = realpathSync(join(import.meta.dir, "../../../..")), skill = join(root, "skills/spec");
const NEXT = "dead0001-1234-4567-8912-123456789abc", OTHER = "4efef1e3-0f75-4623-beeb-95b1e6509824", THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824";
const COMMON = "oversee-crew.md", ONE = "references/crew/one-spec.md", ONE_START = "references/crew/one-spec-start.md", TAKING = "references/crew/succession.md", BOARD = "references/crew/start.md";

let crew: CrewInHub;
const { SPEC_HUB } = process.env;
beforeEach(async () => { crew = await crewInHub(); process.env.SPEC_HUB = crew.hub.root; });
afterEach(() => { crew.cleanup(); if (SPEC_HUB === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = SPEC_HUB; });

const procedures = (answer: string) => [...answer.matchAll(/^<procedure file="(.+)">$/gm)].map(([, file]) => file!.slice(skill.length + 1));

// A Claude chat, with the sessions its list shows.
function claude(session: string, live: readonly string[] = [session]) {
  const deps = { ...crew.deps, env: { CLAUDE_CODE_SESSION_ID: session }, liveSessions: () => ({ ok: true as const, value: live.map(sessionId => liveSession({ sessionId, cwd: crew.root, status: "busy" })) }) };
  const type = (...argv: string[]) => runClaudeCommand(argv, crew.root, deps);
  return { deps, type, load: (request: string) => runClaudeCommand(["context", "-"], crew.root, deps, async () => request),
    raw: (...argv: string[]) => runForSession(argv, crew.root, deps) };
}

// Loading the skill, then the one command that its answer names.
async function overseen(chat: ReturnType<typeof claude>, request = "oversee-crew alpha") {
  const first = await chat.load(request), step = /^bun "(.+)" (crew overseer .+)$/m.exec(first);
  if (!step) throw Error("no briefing step in " + first);
  expect(step[1]).toBe(join(skill, "tools/spec.ts"));
  expect(procedures(first)).toEqual([]);
  return chat.type(...step[2]!.split(" "));
}

function rotatedTo(session: string, stage: "started" | "cancelled" = "started") {
  const run = crew.runs()[0]!;
  valueOf(crew.crews.store.change(all => ({ ok: true, value: { ...all, rotations: [{ id: "move", run: run.id, byOverseer: run.overseer!, n: 2, title: "alpha oversee-crew 2", stage, sender: "p1", session, madeAt: crew.now() }] } })));
}

test("a running owner goes on while its paused crew waits for the successor, who gets the takeover first", async () => {
  crew.change({ state: "paused" });
  rotatedTo(NEXT);
  const owner = await overseen(claude(OWN, [OWN, NEXT])), next = await overseen(claude(NEXT, [OWN, NEXT]));
  expect(procedures(owner)).toEqual([COMMON, ONE]);
  expect(procedures(next)).toEqual([TAKING, COMMON, ONE]);
  for (const answer of [owner, next]) {
    expect(answer.split("Crew on alpha · paused")).toHaveLength(2);
    expect(answer).toContain("Only the user's word ends a pause");
  }
  expect(next).toContain("When it refuses, stop");
  expect(next).toEndWith("Next: crew start --spec alpha");
});

test("after a failed transfer the owner goes on, and the chat that came too late gets only the refusal", async () => {
  rotatedTo(NEXT, "cancelled");
  expect(procedures(await overseen(claude(OWN)))).toEqual([COMMON, ONE]);
  const late = claude(NEXT, [OWN, NEXT]), refusal = await overseen(late);
  expect(refusal).toContain("came too late");
  expect(refusal).toBe(await late.raw("crew", "overseer", "--spec", "alpha"));
});

test("the command a rotation starts leads the successor to the crew, and then only that one can start workers", async () => {
  crew.change({ state: "paused", workers: 2 });
  rotatedTo(NEXT);
  const next = claude(NEXT, [OWN, NEXT]), { prompt } = overseerStart({ runtime: "claude", cwd: crew.root, title: "alpha oversee-crew 2", spec: "alpha", permissions: "acceptEdits" });
  const answer = await overseen(next, prompt.replace("/spec-driven:spec ", ""));
  const step = answer.split("Next: ").at(-1)!;
  expect(await next.type(...step.split(" "))).toContain("taken over from " + OWN);
  expect(crew.runs()).toMatchObject([{ overseer: NEXT, state: "paused", workers: 2 }]);
  const old = claude(OWN, [OWN, NEXT]);
  expect(await old.type("crew", "launch", "execute", "alpha", "1")).toContain("another session took this crew over");
  expect(procedures(await overseen(old))).toEqual([TAKING]);
  expect(procedures(await overseen(next))).toEqual([COMMON, ONE]);
});

test("whoever lost its crew gets no operating steps while another session runs it", async () => {
  crew.change({ overseer: OTHER });
  const answer = await overseen(claude(OWN, [OWN, OTHER]));
  expect(procedures(answer)).toEqual([TAKING]);
  expect(answer).toContain("change nothing unless the user asked for the takeover");
  expect(answer).toContain(`only then read these files whole:\n- ${join(skill, COMMON)}\n- ${join(skill, ONE)}`);
  const lost = claude(OWN, [OWN, OTHER]);
  expect(await lost.type("crew", "start", "--spec", "alpha")).toContain("It moves when the user asks for it");
  expect(await lost.type("crew", "launch", "execute", "alpha", "1")).toContain("another session took this crew over");
  expect(crew.workers()).toEqual([]);
  expect(crew.runs()[0]?.overseer).toBe(OTHER);
});

test("a crew that was handed off has to be taken over first, also by the chat that gave it up", async () => {
  changeCrew("handoff", ["--spec", "alpha"], crew.crews, claude(OWN).deps);
  for (const session of [OWN, OTHER]) expect(procedures(await overseen(claude(session)))).toEqual([TAKING, COMMON, ONE]);
});

test("a crew of its own spec and one for the whole board start by different steps", async () => {
  expect(procedures(await overseen(claude(OWN), "oversee-crew beta"))).toEqual([ONE_START, COMMON, ONE]);
  expect(procedures(await overseen(claude(OWN), "oversee-crew"))).toEqual([BOARD, COMMON]);
});

test("the plain command stays as it is, and Codex gets the same steps from its one request", async () => {
  const chat = claude(OWN), plain = await chat.type("crew", "overseer", "--spec", "alpha");
  expect(plain).toBe(await chat.raw("crew", "overseer", "--spec", "alpha"));
  expect(plain).not.toContain("<procedure");
  const codex = crew.session("codex-" + THREAD, crew.root).deps;
  crew.change({ overseer: "codex-" + THREAD });
  const asked: string[] = [];
  const enter = (...argv: string[]) => runCodexCommand(argv, crew.root, codex, (...given) => { asked.push(given[0].join(" ")); return runForSession(...given); });
  const full = await enter("spec", "oversee-crew alpha");
  expect(procedures(full)).toEqual([COMMON, ONE]);
  expect(await enter("spec", "oversee alpha")).toBe(full);
  expect(await enter("spec-oversee-crew", "alpha")).toBe(full);
  expect(asked).toEqual(Array(3).fill("crew overseer --spec alpha"));
});

test("words beside the spec leave the name to the reader and never reach a command line", async () => {
  const said = await claude(OWN).load("oversee-crew alpha $(touch x) in the cloud");
  expect(said).toContain('crew overseer --guide [--spec <spec>]');
  expect(said).not.toContain("touch");
});

test("each role's whole procedure fits what Claude shows, beside a briefing of 3,000 characters", () => {
  // The delivery names files by their full path, so the plugin's folder counts too. An installed one has about 90 characters.
  const roomForWarnings = 1_000, shown = 30_000, longFolder = 100;
  for (const [role, briefing] of [["continue", 3_000], ["succeed", 3_000], ["ask", 3_000], ["start", 200]] as const) for (const named of [true, false]) {
    const front = deliverCrew(skill, { crew: { role, named, cloud: true }, pack: "b".repeat(briefing) });
    const paths = front.split(root).length - 1;
    expect(front.length + paths * (longFolder - root.length) + briefing, `${role} ${named}`).toBeLessThan(shown - roomForWarnings);
  }
});

test("a briefing that leaves no room keeps its place, and the files that did not fit are named", () => {
  const front = deliverCrew(skill, { crew: { role: "succeed", named: true, cloud: false }, pack: "b".repeat(9_000) }, { room: 29_000 });
  expect(front).toContain(`did not fit. Read them whole before you act:\n- ${join(skill, COMMON)}\n`);
  expect(procedures(front)).toContain(TAKING);
  expect(front.length + 9_000).toBeLessThan(29_000);
  expect(front).toContain(readFileSync(join(skill, TAKING), "utf8").trim());
});
