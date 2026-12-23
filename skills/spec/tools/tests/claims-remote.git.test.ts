import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { readHolder } from "../claims/remote";
import { claimOriginKey } from "../claims/managed-store";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import { claimDocument } from "./runtime-claim-factories";
import { claimRef, CLAIM_REFS } from "../claims/remote-payload";
import { gitRemotePort, type RemotePort } from "../claims/remote-take";
import { gitAt } from "../core/git";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { remotePortContract } from "./remote-port-contract";

describe("remote claims on a bare origin", () => {
  let repo: TestRepo;
  let desktop: WorkingCopy;

  beforeAll(() => {
    repo = repoWithOrigin("spec-claims-remote-");
    desktop = repo.clone("desktop");
  });
  afterAll(() => repo.cleanup());

  const portAt = (dir: string): RemotePort => {
    const port = gitRemotePort(gitAt(dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    return port;
  };

  function resetClaims(): void {
    const claims = repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname)", CLAIM_REFS);
    for (const ref of claims.split("\n").filter(Boolean)) repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
    repo.git("remote", "set-url", "origin", repo.origin);
  }

  remotePortContract("gitRemotePort", () => {
    resetClaims();
    return {
      port: portAt(repo.dir),
      elsewhere: portAt(desktop.dir),
      branch: "main",
      goOffline: () => repo.git("remote", "set-url", "origin", join(repo.root, "missing.git")),
    };
  });

  const holder = { user: "Антон", host: "desktop" };
  const read = () => readRemoteClaimDocuments(repo.dir, { read: readOriginClaims(isolatedRunner), legacySource: () => undefined });

  function publish(phase: string, ref = claimRef("alpha", phase)) {
    const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const record = { ...claimDocument({ phase }).record, holder };
    const sha = origin("commit-tree", origin("rev-parse", "HEAD^{tree}"), "-m", JSON.stringify(record));
    origin("update-ref", ref, sha);
    return { sha, record };
  }

  test("current origin SHA and payload win over stale refs and replacements without changing any refs or FETCH_HEAD", async () => {
    resetClaims();
    repo.git("config", "--add", "remote.origin.fetch", "+refs/spec-claims/*:refs/spec-claims-remote/*");
    repo.git("config", "fetch.prune", "true");
    repo.git("fetch", "origin", "main");
    repo.git("update-ref", "refs/spec-claims-remote/alpha/1", repo.git("rev-parse", "HEAD"));
    const one = publish("1");
    const two = publish("2");
    const before = repo.git("show-ref");
    const remoteBefore = repo.git("--git-dir", repo.origin, "show-ref");
    const fetchHead = () => readFileSync(join(repo.dir, ".git", "FETCH_HEAD"), "utf8");
    const previous = fetchHead();
    const result = await read();
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.map(({ sha, document }) => ({ sha, record: document.record }))).toEqual([one, two]);
    expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(remoteBefore);
    expect(repo.git("show-ref")).toBe(before);
    expect(fetchHead()).toBe(previous);
    repo.git("replace", one.sha, repo.git("rev-parse", "HEAD"));
    const replaced = await read();
    expect(replaced.ok && replaced.value[0]?.document.record).toEqual(one.record);
    repo.git("--git-dir", repo.origin, "update-ref", "-d", claimRef("alpha", "1"));
    const remaining = await read();
    expect(remaining.ok && remaining.value.map(({ sha }) => sha)).toEqual([two.sha]);
  });

  test("a valid document published under a different target refuses the observation", async () => {
    resetClaims();
    publish("1", claimRef("beta", "1"));
    const result = await read();
    expect(!result.ok && result.reason).toContain("does not match stored target");
  });

  test("no claims and an offline origin are distinct even with a local cached claim", async () => {
    resetClaims();
    repo.git("update-ref", "refs/spec-claims-remote/alpha/1", repo.git("rev-parse", "HEAD"));
    expect(await read()).toEqual({ ok: true, value: [] });
    repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    expect((await read()).ok).toBe(false);
  });

  test("the holder is git's author name plus the given host", () => {
    expect(readHolder(gitAt(repo.dir, isolatedRunner), "laptop")).toEqual({ user: "spec-tests", host: "laptop" });
  });
});

describe("origin keys across linked worktrees", () => {
  let repo: TestRepo;
  let sibling: WorkingCopy;
  let neighbor: WorkingCopy;
  beforeAll(() => {
    repo = repoWithOrigin("spec-managed-origin-");
    sibling = repo.addWorktree("other/worker", "feat/other");
    neighbor = repo.addWorktree("neighbor", "feat/neighbor");
    repo.git("init", "-q", "--bare", join(repo.root, "other", "origin.git"));
  });
  afterAll(() => repo.cleanup());

  test("the same relative URL in linked worktrees only shares a key for the same physical origin", () => {
    const key = (copy: WorkingCopy) => {
      const result = claimOriginKey(gitAt(copy.dir, isolatedRunner));
      if (!result.ok || !result.value) throw Error("missing origin key");
      return result.value;
    };
    repo.git("remote", "set-url", "origin", "../origin.git");
    expect(sibling.git("ls-remote", "origin", "HEAD")).toBe("");
    expect(repo.git("ls-remote", "origin", "HEAD")).not.toBe("");
    expect(key(repo)).toBe(key(neighbor));
    expect(key(sibling)).not.toBe(key(repo));
    const expected = key(sibling);
    symlinkSync(sibling.dir, join(repo.root, "alias"));
    repo.git("remote", "set-url", "origin", "../alias/../origin.git");
    expect(key(repo)).toBe(expected);
  });
});

describe("remote claim race", () => {
  let repo: TestRepo;
  const PUSHERS = ["p1", "p2", "p3"];
  const ROUNDS = 3;

  beforeAll(() => {
    repo = repoWithOrigin("spec-claims-remote-race-");
    for (const pusher of PUSHERS) repo.clone(pusher);
  });
  afterAll(() => repo.cleanup());

  test("pushers on separate clones race for one phase and exactly one wins", async () => {
    const rounds = await Promise.all(Array.from({ length: ROUNDS }, (_, round) => race(String(round))));
    for (const outcomes of rounds) expect(outcomes.toSorted()).toEqual(["pushed", "refused", "refused"]);
  });

  async function race(phase: string): Promise<string[]> {
    const startAt = Date.now() + 800;
    const runs = PUSHERS.map((pusher) => {
      const argv = ["bun", join(import.meta.dir, "fixtures", "remote-claim-pusher.ts"), join(repo.root, pusher), pusher, phase, String(startAt)];
      return Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
    });
    return Promise.all(runs.map(async (run) => (await new Response(run.stdout).text()).trim() || (await new Response(run.stderr).text()).trim()));
  }
});
