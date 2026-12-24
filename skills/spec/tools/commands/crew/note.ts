import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Result } from "../../core/result";
import { lookAfterOne } from "../../crew/actions/tick";
import type { CrewDeps } from "../../crew/deps";
import { messageLines } from "../../crew/overseer/briefing";
import { saveNote, type NewInstruction } from "../../crew/overseer/instruction-store";
import { readNote, type KeptNote, type Note } from "../../crew/overseer/note-file";
import { dropWrote } from "../../crew/overseer/wrote-elsewhere";
import { readChats, type CrewChats } from "../../crew/overseer/read-chats";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { marksAfter, wordsFrom } from "../../crew/rules/noting";
import { strangerRefusal } from "../../crew/rules/takeover";
import { SPEC_NAME } from "../../launch/title";
import type { PersonMessage } from "../../runtime/overseer-chat";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";
import { noteAnswer, notUpToDate, tellWorkers, type Telling, type Told } from "./tell-workers";

// `crew note`: what a person said that still counts, and which messages were dealt with. The words come in a file, because a
// command line is kept in logs.

export const NOTE_USAGE = "crew note [--spec <spec>] --file <note.json>";

export async function noteForCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const given = parse(args);
  if (!given) return `usage: ${NOTE_USAGE}`;
  const by = ownSessionId(deps.env) ?? "", run = crewOn(crews.store.read(), crews, given.spec);
  const refused = strangerRefusal(run, by);
  if (refused || !run) return `crew note: ${refused}`;
  const note = noteIn(resolve(root, given.file));
  if (!note.ok) return `crew note: ${note.reason}. Nothing was saved`;
  // Before the chats are read, so what a person writes from now on wakes the overseer again.
  dropWrote(crews.hub, { run: run.id, ...(run.spec !== undefined && { spec: run.spec }) });
  const chats = await readChats(crews.hub, run.id, deps.chatOf);
  const dealtWith = new Set([...note.value.nothingToKeep, ...note.value.keep.flatMap(({ saidIn }) => saidIn)]);
  const keep = kept(note.value, run, chats, dealtWith);
  if (!keep.ok) return `crew note: ${keep.reason}. Nothing was saved`;
  const after = marksAfter(chats.read, dealtWith);
  if ("skipped" in after) return [...messageLines(after.skipped), "crew note: nothing was saved, because the note doesn't name the messages above. Deal with them too: as saidIn of what they say, or under nothingToKeep"].join("\n");
  const saved = saveNote(crews.hub, by, run.id, { keep: keep.value, end: note.value.end, marks: after.marks }, deps.now().getTime());
  if (!saved.ok) return `crew note: ${saved.reason}. Nothing was saved`;
  const unread = chats.unread.map(({ session, reason }) => `The chat of session ${session} can't be read (${reason}), so nothing there counts as noted.`);
  const noted = `Noted: ${[...saved.value, ...note.value.end.map((id) => `${id} ended`)].join(", ") || "nothing to keep"}`;
  return [...unread, ...noteAnswer(noted, await tellNow({ crews, deps, by, run, workers: crewWorkers(crews, root, deps) }))].join("\n");
}

// It is saved, so whatever goes wrong here is left to the next tick. An end nobody saved yet is saved first.
async function tellNow(telling: Telling): Promise<Told[]> {
  const { crews: { store }, by, workers } = telling;
  for (const worker of notUpToDate(telling)) await lookAfterOne({ store, by, workers }, worker);
  return tellWorkers(telling);
}

function noteIn(file: string): Result<Note> {
  let text: string;
  try { text = readFileSync(file, "utf8"); }
  catch { return { ok: false, reason: `can't read ${file}` }; }
  return readNote(text);
}

function kept({ keep }: Note, run: CrewRun, { read, unread }: CrewChats, dealtWith: ReadonlySet<string>): Result<NewInstruction[]> {
  const messages = new Map(read.flatMap((chat) => chat.messages.map((message) => [message.id, message])));
  const unknown = [...dealtWith].find((id) => !messages.has(id));
  // It may stand in a chat that can't be read now. The words are then all there is.
  if (unknown !== undefined && !unread.length) return { ok: false, reason: `no chat of this crew has a message ${unknown}` };
  const rows: NewInstruction[] = [];
  for (const each of keep) {
    const scope = scopeIn(run, each);
    if (!scope.ok) return scope;
    const words = wordsOf(each, messages);
    if (!words.ok) return words;
    const { kind, meaning = words.value, why, forWorkers, replaces, saidIn } = each;
    rows.push({ kind, ...scope.value, words: words.value, meaning, replaces, saidIn, ...(forWorkers && { forWorkers }), ...(why !== undefined && { why }) });
  }
  return { ok: true, value: rows };
}

function wordsOf({ kind, words, saidIn }: KeptNote, messages: ReadonlyMap<string, PersonMessage>): Result<string> {
  // A promise is the overseer's own sentence.
  if (kind === "promise" && words !== undefined) return { ok: true, value: words };
  const sources = saidIn.flatMap((id) => messages.get(id) ?? []);
  if (sources.length === saidIn.length) return wordsFrom(sources, words);
  return words === undefined ? { ok: false, reason: "the message is in a chat that can't be read now. Give what was said as words" } : { ok: true, value: words };
}

function scopeIn(run: CrewRun, { spec, phase }: KeptNote): Result<Pick<NewInstruction, "spec" | "phase">> {
  const about = spec ?? (phase === undefined ? undefined : run.spec);
  if (phase !== undefined && about === undefined) return { ok: false, reason: `phase ${phase} of which spec? Name it as spec` };
  if (about !== undefined && run.spec !== undefined && about !== run.spec) return { ok: false, reason: `this crew works on ${run.spec} only, not on ${about}` };
  return { ok: true, value: { ...(about !== undefined && { spec: about }), ...(phase !== undefined && { phase }) } };
}

function parse(args: readonly string[]): { spec?: string; file: string } | undefined {
  try {
    const { spec, file } = parseArgs({ args: [...args], options: { spec: { type: "string" }, file: { type: "string" } }, strict: true }).values;
    return !file || (spec !== undefined && !SPEC_NAME.test(spec)) ? undefined : { file, ...(spec !== undefined && { spec }) };
  } catch {
    return undefined;
  }
}
