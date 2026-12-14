import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createExclusive, removeIfUnchanged } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { terminalWord } from "../launch/request";

const digest = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");
const entryName = /^entry-[a-f0-9]{64}\.json$/;
const releaseName = /^release-[a-f0-9]{64}\.json$/;

function content(file: string) {
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 2_000_000 || realpathSync(file) !== file)
    throw Error("unsafe handoff receipt");
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
  if (!text || Buffer.byteLength(text) !== info.size) throw Error("incomplete handoff receipt");
  return text;
}

function claudeNoteTurn(text: string) {
  const value = parseJson(text);
  if (!isRecord(value)) throw Error("invalid Claude note receipt");
  const { turn, digest } = value;
  if (typeof turn !== "string" || turn.length > 512 || turn !== turn.trim() || !terminalWord(turn)
    || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest) || text !== JSON.stringify({ turn, digest }))
    throw Error("invalid Claude note receipt");
  return turn;
}

export interface HandoffGroup {
  entry: string;
  intent: string;
  release: string;
  text: string;
  claude: boolean;
  ticks: boolean;
  noteTurn?: string;
}

function groups(dir: string, files: string[], intents: string[]) {
  const entries = files.filter(name => entryName.test(name));
  const releases = files.filter(name => releaseName.test(name));
  const chain = intents.length === 2;
  if ((!chain && intents.length !== 1) || entries.length !== intents.length || releases.length !== intents.length)
    throw Error("ambiguous handoff");
  const active: string[] = [];
  const groups = intents.map(intent => {
    if (!/^[a-f0-9]{64}\.json$/.test(intent)) throw Error("unknown intent");
    const text = content(join(dir, "handoff-intents", intent));
    let entry = entries[0]!;
    let release = releases[0]!;
    if (chain) {
      const row = parseJson(text);
      if (!isRecord(row) || !isRecord(row.request) || !isRecord(row.request.expected) || !isRecord(row.request.expected.local)
        || !isRecord(row.request.expected.local.claim) || !isRecord(row.request.expected.local.claim.ref)
        || !isRecord(row.request.expected.local.claim.ref.source)) throw Error("missing sender");
      const sender = row.request.expected.local.claim.ref.source.runtime;
      if (sender !== "claude" && sender !== "codex") throw Error("unknown sender");
      const name = entries.find(file => files.includes(file + (sender === "claude" ? ".claude" : ".installed")));
      if (!name) throw Error("missing handoff entry");
      entry = name;
      release = "release-" + digest(JSON.stringify(row.request)) + ".json";
    }
    const claude = files.includes(entry + ".claude");
    if (claude === files.includes(entry + ".installed") || active.includes(entry) || active.includes(release))
      throw Error("ambiguous handoff sender");
    const marker = entry + (claude ? ".claude" : ".installed");
    active.push(entry, entry + ".success", marker, entry + ".handoff", release);
    if (!chain && claude && files.includes(entry + ".claude-note")) active.push(entry + ".claude-note");
    const ticks = files.includes(entry + ".ticks");
    if (ticks && !claude && !chain) active.push(entry + ".ticks");
    if (chain && claude) active.push(entry + ".claude-ready", entry + ".claude-note");
    return { entry: join(dir, entry), claude, ticks, intent, release, text };
  });
  if (files.some(name => /^(entry-|release-)/.test(name) && !active.includes(name))) throw Error("extra handoff receipts");
  const current = chain ? groups.find(row => !row.claude) : groups[0];
  const prior = chain ? groups.find(row => row.claude) : undefined;
  if (!current || (chain && !prior)) throw Error("unsupported handoff chain");
  return { active, current, prior };
}

export function handoffHistory(common: string) {
  const dir = stateDirIn(common);
  const nested = join(dir, "handoff-intents");
  const folder = lstatSync(nested, { throwIfNoEntry: false });
  if (!folder) return;
  if (!folder.isDirectory() || realpathSync(nested) !== nested) throw Error("unsafe intents");
  const names = readdirSync(nested);
  if (!names.length) return;
  if (folder.mode & 0o077) throw Error("unsafe intents");
  const intents = names.sort();
  const { active, current, prior } = groups(dir, readdirSync(dir), intents);
  const receipts = active.map(name => ({ name, text: content(join(dir, name)) }));
  for (const { intent, text } of prior ? [prior, current] : [current])
    receipts.push({ name: join("handoff-intents", intent), text });
  const note = receipts.find(row => row.name.endsWith(".claude-note"));
  const noteTurn = !prior && note ? claudeNoteTurn(note.text) : undefined;
  const archive = JSON.stringify({ schema: 1, receipts });
  if (Buffer.byteLength(archive) > 2_000_000) throw Error("oversized handoff archive");
  const key = digest(archive);
  const history = join(common, "spec-driven-handoff-history");
  const destination = join(history, key + ".json");
  function intact() {
    return receipts.every(({ name, text }) => content(join(dir, name)) === text);
  }
  function retire(current: () => boolean, transition: () => boolean) {
    if (!current() || !intact()) return false;
    mkdirSync(history, { recursive: true, mode: 0o700 });
    const stat = lstatSync(history);
    if (!stat.isDirectory() || realpathSync(history) !== history || (stat.mode & 0o077) || !intact() || !current()) return false;
    if (!lstatSync(destination, { throwIfNoEntry: false }) && !createExclusive(destination, archive, crypto.randomUUID())) return false;
    if (content(destination) !== archive || !intact() || !current()) return false;
    const moved = [];
    let done = false;
    try {
      for (const { name, text } of receipts) {
        const path = join(dir, name);
        if (!current() || content(destination) !== archive || content(path) !== text || !removeIfUnchanged(path, text)) return false;
        moved.push({ path, text });
      }
      done = content(destination) === archive && current() && transition();
      return done;
    } finally {
      if (!done && current()) for (const { path, text } of moved) {
        if (realpathSync(dir) !== dir || realpathSync(nested) !== nested || !current()) break;
        createExclusive(path, text, crypto.randomUUID());
      }
    }
  }
  return { key, active, intents, intact, retire, prior, ...current, noteTurn };
}

export type HandoffHistory = NonNullable<ReturnType<typeof handoffHistory>>;
