import * as fs from "node:fs";
import { join } from "node:path";
import { hearNews } from "../../crew/move/news";
import { bookkeeping, change } from "../../hub/change";
import { bringOlder, moveClaimsAndChanges } from "../../old-files/claims-and-changes";
import { planWrites, type RecordOp } from "../../record/plan-writes";
import type { BoardHistory } from "../../old-files/landed";
import { blobVersion } from "../../record/document";
import { sendGroup } from "../../sync/send";
import { stepTo, storedTip, storeStep } from "../../record/confirmed";
import { plannersOfOldVersions } from "../../plan/intents";
import { sendPlanning } from "../../sync/sender-ports";
import { unsentChanges } from "../../record/unsent";
import { sessionDocPath } from "../../sessions/session-doc";
import { legacyClaudeRef } from "../../sessions/own";
import { hubFolder, valueOf } from "../hub-fixture";
import { docOf, fakeRecord, historyOf, seedRecord, viewOfTexts } from "../fake-record";
import { joinedDocs, phaseDoc, sessionDoc, task } from "../record-factories";
import { gitStub } from "../stub-runner";
import { createTree } from "../tree";

export const MOVED = "Moved to the hub. Restart the other open sessions.";
export const SESSION = "0ldc0de1-1234-4567-8912-123456789abc";
// In the middle of a second, because a commit knows only whole ones.
export const QUEUED = Date.parse("2026-12-23T01:00:00.700Z");

export const oldClaim = (spec: string, phase: string) => ({ spec, phase, sessionId: SESSION, workspace: "/trees/" + spec, claimedAt: "2026-12-23T01:00:00.000Z" });

function olderBoard() {
  const record = fakeRecord(), made = new Map<string, number>();
  let away: string | undefined;
  seedRecord(record, joinedDocs("tags", [phaseDoc({ id: "1", title: "Colors", tasks: ["1.1", "1.2", "1.3", "1.4"].map((id) => task({ id })) })], { layout: 4 }));
  const viewAt = (sha: string | undefined) => viewOfTexts(record.filesAt(sha), sha ? { kind: "at", sha } : { kind: "absent" });
  // Version 2.101 wrote what the session did last into the same commit.
  const land = (command: string, args: object, second = Math.floor(QUEUED / 1000)) => {
    const now = viewAt(record.tip), planned = plannersOfOldVersions[command]!(args)!(now);
    if (!("ops" in planned)) throw Error(JSON.stringify(planned));
    const ref = legacyClaudeRef(SESSION), stamp: RecordOp = { op: now.version(sessionDocPath(ref)) ? "replace" : "create", path: sessionDocPath(ref), doc: sessionDoc({ ref, title: `at ${second} ${made.size}` }) };
    const written = planWrites(now, [...planned.ops, stamp], () => []);
    if (written.kind !== "planned") throw Error(JSON.stringify(written));
    made.set(record.landFromAnotherMachine(written.changes), second);
  };
  const read: string[] = [];
  const history = (): BoardHistory => {
    const versions = (sha: string | undefined) => new Map([...record.filesAt(sha)].map(([path, text]) => [path, blobVersion(text)]));
    const shas: string[] = [];
    for (let sha = record.tip; sha !== undefined; sha = record.commits.get(sha)?.parent) shas.unshift(sha);
    return {
      since(second) {
        const first = shas.findIndex((sha) => (made.get(sha) ?? 0) >= second), later = first < 0 ? [] : shas.slice(first), parent = later[0] && record.commits.get(later[0])?.parent;
        return { before: versions(parent), steps: later.map((sha) => {
          const before = versions(record.commits.get(sha)?.parent), after = versions(sha);
          return { second: made.get(sha) ?? 0, changed: new Map([...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).map((path) => [path, after.get(path)])) };
        }) };
      },
      read(version) {
        const [path, text] = shas.flatMap((sha) => [...record.filesAt(sha)]).find(([, each]) => blobVersion(each) === version)!;
        read.push(path);
        return text;
      },
    };
  };
  const asked: string[] = [];
  const ask = async (commonDir: string) => {
    asked.push(commonDir);
    await Bun.sleep(1);
    return away === undefined ? { ok: true, value: history() } as const : { ok: false, reason: away } as const;
  };
  return { record, made, land, asked, ask, read, setAway: (reason?: string) => away = reason };
}

export function world() {
  const home = hubFolder(), tree = createTree("old-files-"), root = fs.realpathSync(tree.root);
  const clone = (name: string) => join(root, name, ".git");
  home.open();
  home.raw((db) => db.run("UPDATE meta SET value = '1' WHERE key = 'min_writer'"));
  const hub = home.open();
  const remember = (name: string, origin?: string) => {
    fs.mkdirSync(join(clone(name), "spec-board"), { recursive: true });
    const project = valueOf(bookkeeping.rememberClone(hub, { commonDir: clone(name), mainDir: join(root, name), ...(origin !== undefined && { origin }) }));
    crewsMoved(name);
    return project;
  };
  const crewsMoved = (name: string) => valueOf(change(hub, (db) => (db.run("INSERT INTO moves (common_dir, move, at) VALUES (?, 'crew', 1)", [clone(name)]), { ok: true, value: undefined, events: "bookkeeping" })));
  const project = remember("app", "git@github.com:org/app.git");
  const { record, made, land, asked, ask, read, setAway } = olderBoard();
  const brought: string[] = [];
  const write = (path: string, value: unknown) => tree.write(join("app/.git/spec-board", path), typeof value === "string" ? value : JSON.stringify(value));
  const gitIn = (name: string) => gitStub({ commonDir: clone(name), ident: "anton", ...(name === "alone" && { answers: [[["git", "remote", "get-url", "origin"], { code: 2 }]] }) });
  return {
    home, hub, root, clone, project, remember, write, tree, land, asked, read,
    brought, published: (phase: object) => made.set(seedRecord(record, { "specs/tags/phases/1.json": phase }), Math.floor(QUEUED / 1000)),
    setAway,
    save: (command: string, args: object, actor: object = {}) => valueOf(change(hub, () => ({ ok: true, value: undefined, events: [{ project, kind: "change-saved", text: command }],
      unsent: [{ project, commonDir: clone("app"), kind: command, args, actor: JSON.stringify(actor), marker: crypto.randomUUID() }] }))),
    queue: (n: number, command: string, args: object, more: object = {}) => write(`outbox/${n}.json`, { n, command, args, session: SESSION, queuedAt: new Date(QUEUED).toISOString(), ...more }),
    send: () => {
      const read = async () => {
        const waiting = new Set(valueOf(unsentChanges(hub, project)).map(({ marker }) => marker));
        const step = valueOf(stepTo(historyOf(record), project, valueOf(storedTip(hub, project)), record.tip!, true, waiting));
        if (typeof step !== "string") valueOf(storeStep(hub, project, step));
        return undefined;
      };
      return sendGroup({ hub, project, record, ...sendPlanning, history: () => historyOf(record), now: () => 1, bring: ({ marker }) => { brought.push(marker); return { kind: "pushed" }; }, refresh: read,
        bringOlder: (clones) => bringOlder({ hub, runner: gitIn("app"), ask, planning: sendPlanning }, project, clones) });
    },
    phase: () => docOf(record, "specs/tags/phases/1.json"),
    move: ({ self, name = "app" }: { self?: string; name?: string } = {}) => moveClaimsAndChanges({ hub, runner: gitIn(name), ask, planning: sendPlanning, ...(self !== undefined && { self }) },
      { commonDir: clone(name), project: hub.db.query<{ project: string }, [string]>("SELECT project FROM clones WHERE common_dir = ?").get(clone(name))!.project }),
    news: (name = "app") => valueOf(hearNews(hub, clone(name))),
    waiting: () => valueOf(unsentChanges(hub, project)),
    files: () => fs.readdirSync(join(clone("app"), "spec-board"), { recursive: true }).map(String).filter((name) => /\.(json|lock)$/.test(name)).sort(),
    [Symbol.dispose]() { home[Symbol.dispose](); tree.cleanup(); },
  };
}

export const addTask = (text: string) => ({ spec: "tags", action: "add", phase: "1", texts: [text] });
