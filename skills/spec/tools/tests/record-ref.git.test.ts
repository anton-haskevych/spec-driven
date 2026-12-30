import { roundFor } from "./after-round";
import { changedDestination, reviewInPlace } from "./revision-transport";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import type { FileChange } from "../core/land-on-ref";
import { serializeDoc } from "../record/document";
import { withMarker } from "../record/event-rules";
import { gitHistory } from "../record/git-history";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { gitRecordReadPort, readRecord } from "../record/read";
import { fetchRecordTip, gitRecordPort, type RecordPort } from "../record/ref";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { landed, recordPortContract } from "./record-port-contract";
import { recordReadPortContract } from "./record-read-port-contract";

let repo: TestRepo;
let desktop: WorkingCopy;
let plain: WorkingCopy;

beforeAll(() => {
  repo = repoWithOrigin("spec-record-ref-");
  desktop = repo.clone("desktop");
  plain = repo.clone("plain");
});
afterAll(() => repo.cleanup());

const laptopGit = () => gitAt(repo.dir, isolatedRunner);
const trackingLock = () => join(repo.dir, ".git", `${RECORD_TRACKING_REF}.lock`);

function portAt(dir: string): RecordPort {
  const port = gitRecordPort(gitAt(dir, isolatedRunner));
  if (!port) throw new Error("no origin");
  return port;
}

function readAt(dir: string) {
  const read = gitRecordReadPort(gitAt(dir, isolatedRunner));
  if (!read) throw new Error("no origin");
  return read;
}

function fetchedStamp(): string {
  const commonDir = gitCommonDir(laptopGit());
  if (!commonDir.ok) throw new Error(commonDir.reason);
  return stateDirIn(commonDir.value, "record-fetched");
}

const gitIn = (dir: string, ...args: string[]) => isolatedRunner.run(["git", ...args], { cwd: dir });

function resetRecord(): void {
  gitIn(repo.root, "--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
  for (const copy of [repo, desktop]) {
    gitIn(copy.dir, "update-ref", "--no-deref", "-d", RECORD_TRACKING_REF);
    gitIn(copy.dir, "remote", "set-url", "origin", repo.origin);
    gitIn(copy.dir, "config", "--unset-all", "fetch.negotiationAlgorithm");
  }
  rmSync(trackingLock(), { force: true });
  rmSync(fetchedStamp(), { force: true });
}

function landElsewhere(changes: readonly FileChange[]): string {
  const desktopPort = portAt(desktop.dir);
  const tip = desktopPort.fetchTip();
  if (tip.kind !== "at" && tip.kind !== "absent") throw new Error(`desktop fetch ${tip.kind}`);
  return landed(desktopPort, tip, changes);
}

recordPortContract("gitRecordPort", () => {
  resetRecord();
  return {
    port: portAt(repo.dir),
    landElsewhere,
    goOffline: () => repo.git("remote", "set-url", "origin", join(repo.root, "missing.git")),
    holdLock: () => {
      mkdirSync(join(trackingLock(), ".."), { recursive: true });
      writeFileSync(trackingLock(), "");
    },
    breakFetch: () => repo.git("config", "fetch.negotiationAlgorithm", "bogus"),
  };
});

recordReadPortContract("gitRecordReadPort", () => {
  resetRecord();
  return {
    port: portAt(repo.dir),
    read: readAt(repo.dir),
    newRead: () => readAt(repo.dir),
    landElsewhere,
    deleteOnOrigin: () => repo.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF),
  };
});

describe("gitRecordPort adapter", () => {
  const path = "specs/alpha/list.json";
  const published = serializeDoc({ title: "published" });
  const local = serializeDoc({ title: "local" });

  test.each([false, true])("a symbolic board ref cannot redirect a refresh or supply cached data (published: %p)", (exists) => {
    resetRecord();
    if (exists) landElsewhere([{ path, text: published }]);
    const branch = "refs/heads/preserve";
    const head = repo.git("rev-parse", "HEAD");
    repo.git("update-ref", branch, head);
    repo.git("symbolic-ref", RECORD_TRACKING_REF, branch);
    const read = readAt(repo.dir);
    expect(read.fetchTip().kind).toBe("failed");
    expect(read.trackingTip()).toBeUndefined();
    expect(readRecord(read, { from: "origin", now: new Date() })).toMatchObject({ kind: "none", problem: expect.any(String) });
    expect(repo.git("rev-parse", "--verify", branch)).toBe(head);
    expect(repo.git("symbolic-ref", RECORD_TRACKING_REF)).toBe(branch);
  });

  test("configured refmaps, pruning and FETCH_HEAD cannot redirect the object fetch", () => {
    resetRecord();
    const sha = landElsewhere([{ path, text: published }]);
    const branch = "refs/heads/untouched";
    const head = repo.git("rev-parse", "HEAD");
    const fetchHead = join(repo.dir, ".git", "FETCH_HEAD");
    writeFileSync(fetchHead, "previous fetch\n");
    repo.git("update-ref", branch, head);
    repo.git("update-ref", "refs/remotes/origin/kept", head);
    const mapping = "+" + RECORD_REF + ":" + branch;
    repo.git("config", "--add", "remote.origin.fetch", mapping);
    repo.git("config", "fetch.prune", "true");
    try {
      expect(readAt(repo.dir).fetchTip()).toEqual({ kind: "at", sha });
      expect(repo.git("rev-parse", RECORD_TRACKING_REF)).toBe(sha);
      expect(repo.git("rev-parse", branch)).toBe(head);
      expect(repo.git("rev-parse", "refs/remotes/origin/kept")).toBe(head);
      expect(readFileSync(fetchHead, "utf8")).toBe("previous fetch\n");
    } finally {
      repo.git("config", "--unset", "fetch.prune");
      repo.git("config", "--fixed-value", "--unset", "remote.origin.fetch", mapping);
    }
  });

  test.each(["redirect", "local change", "origin change"])("one advertised snapshot and protected tracking after a mid-fetch %s", (change) => {
    resetRecord();
    const sha = landElsewhere([{ path, text: serializeDoc({ change }) }]);
    const head = repo.git("rev-parse", "HEAD");
    const git = gitAt(repo.dir, { run(argv, opts) {
      const result = isolatedRunner.run(argv, opts);
      if (argv[1] === "fetch") {
        if (change === "redirect") repo.git("symbolic-ref", RECORD_TRACKING_REF, "refs/heads/main");
        if (change === "local change") repo.git("update-ref", RECORD_TRACKING_REF, head);
        if (change === "origin change") landElsewhere([{ path, text: local }]);
      }
      return result;
    } });
    expect(fetchRecordTip(git).kind).toBe(change === "origin change" ? "at" : change === "local change" ? "busy" : "failed");
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(readAt(repo.dir).trackingTip()).toBe(change === "origin change" ? sha : change === "local change" ? head : undefined);
    if (change === "origin change") expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).not.toBe(sha);
  });

  function replacement() {
    resetRecord();
    const port = portAt(repo.dir);
    const sha = landed(port, { kind: "absent" }, [{ path, text: published }]);
    const tip = { kind: "at", sha } as const;
    const other = port.commit(tip, [{ path, text: local }], "local only");
    if (!other.ok) throw Error(other.reason);
    const blob = repo.git("rev-parse", sha + ":" + path);
    return { port, tip, other: other.value, blob };
  }

  test("listing a published record ignores local replacement commits", () => {
    const { port, tip, other, blob } = replacement();
    repo.git("replace", tip.sha, other);
    try {
      const versions = port.blobIdsByPath(tip.sha);
      expect(versions.ok && versions.value.get(path)).toBe(blob);
    } finally {
      repo.git("replace", "-d", tip.sha);
    }
  });

  test("neither lazy nor batched reads substitute local blobs under the published id", () => {
    const { port, other, blob } = replacement();
    repo.git("replace", blob, other + ":" + path);
    try {
      const single = port.readBlob(blob);
      const batch = port.readBlobs([blob]);
      expect([single.ok && single.value, batch.ok && batch.value.get(blob)]).toEqual([published, published]);
    } finally {
      repo.git("replace", "-d", blob);
    }
  });

  test("an unrelated board update cannot carry a local replacement into the next snapshot", () => {
    const { port, tip, other } = replacement();
    repo.git("replace", tip.sha, other);
    try {
      const next = port.commit(tip, [{ path: "second.json", text: "{}\n" }], "update second");
      if (!next.ok) throw Error(next.reason);
      expect(repo.git("--no-replace-objects", "show", next.value + ":" + path)).toBe(published.trimEnd());
    } finally {
      repo.git("replace", "-d", tip.sha);
    }
  });

  test("no origin: no port", () => {
    expect(gitRecordPort(gitAt(repo.root, isolatedRunner))).toBeUndefined();
  });

  test("a commit of many documents writes their blobs in one git call, each at its path", () => {
    resetRecord();
    const calls: string[] = [];
    const counting = gitRecordPort(gitAt(repo.dir, { run: (argv, options) => (calls.push(argv.join(" ")), isolatedRunner.run(argv, options)) }));
    const changes = Array.from({ length: 40 }, (_, index) => ({ path: `cards/0/c${index + 1}.json`, text: serializeDoc({ id: `c${index + 1}` }) }));
    const commit = counting?.commit({ kind: "absent" }, [...changes, { path: "gone.json", text: undefined }], "record: many");
    if (!commit?.ok) throw new Error(commit?.reason ?? "no port");
    expect(calls.filter((call) => call.includes("hash-object")).length).toBe(1);
    expect(repo.git("show", `${commit.value}:cards/0/c7.json`)).toBe(serializeDoc({ id: "c7" }).trimEnd());
    expect(repo.git("ls-tree", "-r", "--name-only", commit.value).split("\n").length).toBe(40);
  });

  test("the record ref is not a branch: a plain fetch doesn't bring it", () => {
    resetRecord();
    landElsewhere([{ path: "a.json", text: "{}\n" }]);
    plain.git("fetch", "-q", "origin");
    expect(plain.git("for-each-ref", "--format=%(refname)", "refs/spec-board-remote", "refs/spec-board")).toBe("");
    expect(repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname)", RECORD_REF)).toBe(RECORD_REF);
  });
});

const TOLD = { to: "a", spec: "alpha", phase: "1", text: 'Theirs was: "one, two: {three}\nfour"' };

test("the versions of one document come from another clone's commits, each with the change that made it, and a replaced record says so", () => {
  resetRecord();
  const at = (text: string | undefined, path = "notes.json") => landElsewhere([{ path, text }]);
  const own = () => gitHistory(laptopGit(), portAt(repo.dir)), first = at("one");
  const session = { path: sessionDocPath(legacyClaudeRef("t")), text: "{}" };
  const port = portAt(desktop.dir), marked = port.commit({ kind: "at", sha: first }, [{ path: "notes.json", text: "two" }, session], withMarker("note", "m1", [TOLD]));
  if (!marked.ok) throw new Error(marked.reason);
  expect(port.push(marked.value, { kind: "at", sha: first })).toEqual({ kind: "pushed" });
  at("not this one", "other.json");
  const deleted = at(undefined);
  const tip = at("one");
  expect(own().versions("notes.json", first, tip)).toEqual({ ok: true, value: [{ commit: first, text: "one" }, { commit: marked.value, text: "two", marker: "m1", person: expect.any(String), bySession: "t" }, { commit: deleted, person: expect.any(String) }, { commit: tip, text: "one", person: expect.any(String) }] });
  expect(own().commits(first, marked.value)).toMatchObject({ ok: true, value: [{ marker: "m1", bySession: "t", told: [TOLD] }] });
  expect(own().versions("notes.json", tip, first)).toEqual({ ok: true, value: "replaced" });
  expect(own().versions("notes.json", first, "f".repeat(40)).ok).toBe(false);
});

test("an existing joined review preserves a concurrent update and unrelated local work", async () => {
  resetRecord();
  await reviewInPlace({ repo, peer: desktop, runner: isolatedRunner, refresh: roundFor, land: landElsewhere });
  changedDestination(repo, desktop, portAt(repo.dir));
}, 60_000);
