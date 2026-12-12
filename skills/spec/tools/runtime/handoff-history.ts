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

export function handoffHistory(common: string) {
  const dir = stateDirIn(common);
  const nested = join(dir, "handoff-intents");
  const folder = lstatSync(nested, { throwIfNoEntry: false });
  if (!folder) return;
  if (!folder.isDirectory() || realpathSync(nested) !== nested) throw Error("unsafe intents");
  const names = readdirSync(nested);
  if (!names.length) return;
  const [intent] = names;
  const files = readdirSync(dir);
  const entry = files.find(name => entryName.test(name));
  const release = files.find(name => releaseName.test(name));
  if ((folder.mode & 0o077) || !entry || !release || names.length !== 1 || !intent || !/^[a-f0-9]{64}\.json$/.test(intent))
    throw Error("ambiguous handoff");
  const claude = files.includes(entry + ".claude");
  if (claude === files.includes(entry + ".installed")) throw Error("ambiguous handoff sender");
  const marker = entry + (claude ? ".claude" : ".installed");
  const active = [entry, entry + ".success", marker, entry + ".handoff", release];
  const pin = entry + ".claude-note";
  if (claude && files.includes(pin)) active.push(pin);
  const ticks = files.includes(entry + ".ticks");
  if (ticks && !claude) active.push(entry + ".ticks");
  if (files.some(name => /^(entry-|release-)/.test(name) && !active.includes(name))) throw Error("extra handoff receipts");
  const receipts = active.map(name => ({ name, text: content(join(dir, name)) }));
  const note = receipts.find(row => row.name === pin);
  const noteTurn = note && claudeNoteTurn(note.text);
  const text = content(join(nested, intent));
  receipts.push({ name: join("handoff-intents", intent), text });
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
  return { key, active, intent, intact, retire, ticks, claude, noteTurn, entry: join(dir, entry), release, text };
}

export type HandoffHistory = NonNullable<ReturnType<typeof handoffHistory>>;
