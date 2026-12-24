import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claimsOf, storeTaken } from "../claims/claim-store";
import { releaseClaim } from "../claims/release";
import { takeOnRemote } from "../claims/take-claim";
import { gitRemotePort } from "../claims/remote";
import { pushClaim } from "./claims-in-hub";
import { gitAt, gitCommonDir } from "../core/git";
import { waitForMainFolder } from "../workspaces/main-folder-turn";
import type { AsyncRunner, Runner } from "../core/run";
import { eventsAfter } from "../hub/events";
import { confirmedRecord } from "../record/confirmed";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { crewStore } from "../crew/crew-store";
import type { Worker } from "../crew/rules/crews";
import { pushedBranch } from "../sync/cloud-tips";
import { openUpkeep, type Upkeep } from "../sync/keep-current";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";

let shared: TestRepo;
// Two clones on this machine, and one on another.
let repo: WorkingCopy;
let other: WorkingCopy;
let taras: WorkingCopy;
let home: ReturnType<typeof hubFolder>;
let upkeep: Upkeep;
const saved = process.env.SPEC_HUB;

const NOW = { every: 0 };
const open = (clone: WorkingCopy, network = isolatedAsyncRunner) => valueOf(openUpkeep(clone.dir, isolatedRunner, network));
const events = () => valueOf(eventsAfter(upkeep.hub, { hub: upkeep.hub.id, seq: 0 })).events;
const texts = (kind: string) => events().filter((event) => event.kind === kind).map(({ text }) => text);

// Another person's machine: it has a hub of its own, so ours learns of its work from the remote only.
function elsewhere(work: () => void | Promise<void>) {
  const other = hubFolder();
  process.env.SPEC_HUB = other.root;
  return Promise.resolve(work()).finally(() => {
    process.env.SPEC_HUB = home.root;
    other[Symbol.dispose]();
  });
}

const boardWrite = (clone: WorkingCopy, spec: string, message: string) => writeRecord(gitRecordPort(gitAt(clone.dir, isolatedRunner))!,
  () => ({ ops: [{ op: "create", path: `specs/${spec}/spec.json`, doc: { spec } }], message }), { validate: () => [] });

const claim = (phase: string, sessionId = "s1") => ({ claim: { spec: "tags", phase, sessionId, workspace: "/w", claimedAt: "2026-12-23T10:00:00Z" }, holder: { user: "taras", host: "tmac" } });

beforeAll(() => {
  shared = repoWithOrigin("spec-upkeep-");
  shared.write("src/app.ts", "one\n");
  shared.commitAll("base");
  shared.git("push", "-q", "origin", "main");
  [repo, other, taras] = [shared.clone("mine"), shared.clone("other"), shared.clone("taras")];
});

afterAll(() => shared.cleanup());

beforeEach(() => {
  home = hubFolder();
  process.env.SPEC_HUB = home.root;
  for (const clone of [repo, other, taras]) {
    clone.git("fetch", "-q", "origin");
    clone.git("reset", "-q", "--hard", "origin/main");
  }
  upkeep = open(repo);
});

afterEach(() => {
  upkeep.close();
  home[Symbol.dispose]();
  process.env.SPEC_HUB = saved;
});

test("one round brings the board, claims, main and branches of another machine, and the main folder follows", async () => {
  await boardWrite(repo, "first", "record: join first");
  repo.git("worktree", "add", "-q", "-b", "feat/tags", join(shared.root, "tree"));
  repo.git("push", "-q", "origin", "feat/tags");
  await upkeep.current(NOW);
  await elsewhere(async () => {
    await boardWrite(taras, "tags", "record: join tags");
    pushClaim(gitAt(taras.dir, isolatedRunner), claim("4"), { kind: "absent" });
    taras.write("src/app.ts", "two\n");
    taras.commitAll("edit the app");
    taras.git("push", "-q", "origin", "main", "main:feat/tags");
  });
  await upkeep.current(NOW);

  expect(valueOf(upkeep.freshness()).problem).toBeUndefined();
  expect(valueOf(confirmedRecord(upkeep.hub, upkeep.project)).paths()).toEqual(expect.arrayContaining(["specs/first/spec.json", "specs/tags/spec.json"]));
  expect(events().slice(-5).map(({ kind, spec, phase, person, text }) => [kind, spec, phase, person, text])).toEqual([
    ["board-changed", "tags", undefined, "spec-tests", "join tags"],
    ["claim-taken", "tags", "4", "taras", "taras took phase 4 of tags on tmac."],
    ["main-moved", undefined, undefined, "spec-tests", "Newest on main: edit the app"],
    ["branch-moved", undefined, undefined, "spec-tests", "Newest on feat/tags: edit the app"],
    ["main-folder-moved", undefined, undefined, undefined, "Your main folder moved forward by 1 commit."],
  ]);
  expect(repo.git("status", "--porcelain", "-b")).toStartWith("## main...origin/main");
  expect(repo.git("rev-parse", "HEAD")).toBe(taras.git("rev-parse", "HEAD"));
  // A person may compare their branch with this ref before they force a push.
  expect(repo.git("rev-parse", "refs/remotes/origin/feat/tags")).not.toBe(taras.git("rev-parse", "HEAD"));
});

test("a round sees the push of a cloud worker without fetching it, and nobody asks for its branch once it left", async () => {
  const branch = "cloud/tags-1-1a2b3c4d", store = crewStore(upkeep.hub);
  const worker: Worker = { id: "1a2b3c4d-0", project: upkeep.project, host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 1, state: "started", session: "cloud-1a2b3c4d", cloud: { branch } };
  valueOf(store.change((crews) => ({ ok: true, value: { ...crews, workers: [worker] } })));
  const pushes = (text: string) => {
    taras.write("src/cloud.ts", text);
    taras.commitAll(text);
    taras.git("push", "-q", "origin", `HEAD:refs/heads/${branch}`);
    return taras.git("rev-parse", "HEAD");
  };
  const first = pushes("one\n");
  await upkeep.current(NOW);
  expect(valueOf(pushedBranch(upkeep.hub, upkeep.project, branch)).tip).toBe(first);
  expect(isolatedRunner.run(["git", "cat-file", "-e", first], { cwd: repo.dir }).code).not.toBe(0);
  valueOf(store.change((crews) => ({ ok: true, value: { ...crews, workers: [{ ...worker, state: "withdrawn" }] } })));
  pushes("two\n");
  await upkeep.current(NOW);
  expect(valueOf(pushedBranch(upkeep.hub, upkeep.project, branch)).tip).toBe(first);
});

test("commits of two people that arrive together give each phase who changed it", async () => {
  await boardWrite(repo, "start", "record: join start");
  await upkeep.current(NOW);
  const changes = (clone: WorkingCopy, person: string, phase: string) => {
    const by: Runner = { run: (argv, options) => isolatedRunner.run(argv, { ...options, env: { GIT_AUTHOR_NAME: person, ...options?.env } }) };
    return writeRecord(gitRecordPort(gitAt(clone.dir, by))!, () => ({ ops: [{ op: "create", path: `specs/tags/phases/${phase}.json`, doc: { id: phase } }], message: `record: phase ${phase}` }), { validate: () => [] });
  };
  await elsewhere(async () => {
    await changes(taras, "Taras", "7");
    await changes(other, "Vera", "8");
  });
  await upkeep.current(NOW);
  expect(events().filter(({ kind, phase }) => kind === "board-changed" && phase).map(({ phase, person }) => [phase, person])).toEqual([["7", "Taras"], ["8", "Vera"]]);
});

test("what a command of this machine pushed is in the hub before the next round, once", async () => {
  await upkeep.current(NOW);
  await boardWrite(repo, "people", "record: join people");
  const git = gitAt(repo.dir, isolatedRunner);
  const remote = gitRemotePort(git)!, taken = takeOnRemote({ hub: upkeep.hub, project: upkeep.project, remote, pid: process.pid, now: Date.now }, claim("5"));
  if (taken.kind !== "taken") throw Error("not taken");
  storeTaken(upkeep.hub, upkeep.project, taken.claim, taken.since);
  expect(texts("board-changed")).toEqual(["join people"]);
  expect(valueOf(claimsOf(upkeep.hub, upkeep.project))).toContainEqual(expect.objectContaining({ phase: "5", person: "taras", sha: taken.claim.sha }));
  releaseClaim(upkeep.hub, remote, valueOf(claimsOf(upkeep.hub, upkeep.project)).find(({ phase }) => phase === "5")!);
  expect(valueOf(claimsOf(upkeep.hub, upkeep.project)).map(({ phase }) => phase)).not.toContain("5");
  const before = events().length;
  await upkeep.current(NOW);
  expect(events()).toHaveLength(before);
});

test("an edit in the way is named once, and the folder follows when it is gone", async () => {
  await upkeep.current(NOW);
  for (const text of ["three\n", "four\n"]) {
    taras.write("src/app.ts", text);
    taras.commitAll("edit");
    taras.git("push", "-q", "origin", "main");
    repo.write("src/app.ts", "mine\n");
    await upkeep.current(NOW);
  }
  await upkeep.current(NOW);
  expect(texts("main-folder-held")).toEqual(["Main is 1 commit behind. Your edit in src/app.ts is in the way. It was left alone."]);
  expect(repo.git("status", "--porcelain")).toBe("M src/app.ts");
  repo.git("checkout", "-q", "--", "src/app.ts");
  await upkeep.current(NOW);
  expect(repo.git("show", "HEAD:src/app.ts")).toBe("four");
});

test("the folder waits while somebody publishes from it, and a second clone moves only its own", async () => {
  await upkeep.current(NOW);
  const second = open(other);
  taras.write("src/new.ts", "new\n");
  taras.commitAll("new file");
  taras.git("push", "-q", "origin", "main");
  const giveBack = valueOf(waitForMainFolder(valueOf(gitCommonDir(gitAt(repo.dir, isolatedRunner)))));
  await upkeep.current(NOW);
  expect(existsSync(join(repo.dir, "src/new.ts"))).toBeFalse();
  await second.current({ every: 60_000 });
  second.close();
  expect(existsSync(join(shared.root, "other/src/new.ts"))).toBeTrue();
  giveBack();
  await upkeep.current(NOW);
  expect(existsSync(join(repo.dir, "src/new.ts"))).toBeTrue();
});

test("a remote that doesn't answer is asked once, keeps what is known, and says since when", async () => {
  await upkeep.current(NOW);
  const calls: string[] = [];
  const dead: AsyncRunner = { async run(argv) {
    calls.push(argv.join(" "));
    return { code: 124, stdout: "", stderr: "timed out after 10000 ms" };
  } };
  const offline = open(repo, dead);
  await offline.current(NOW);
  await offline.current(NOW);
  expect(calls).toHaveLength(1);
  expect(offline.freshness()).toMatchObject({ value: { problem: { text: "timed out after 10000 ms", since: expect.any(Number) } } });
  expect(valueOf(confirmedRecord(offline.hub, offline.project)).paths()).toContain("specs/first/spec.json");
  offline.close();
});
