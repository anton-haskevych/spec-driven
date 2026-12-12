import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readHolder } from "../claims/remote";
import { manageClaim } from "../claims/managed";
import { claimOriginKey } from "../claims/managed-store";
import { checkPublicationRace, claimDeps, claimPath, holder, preview, releaseOf, take, target } from "./claims-managed-fixture";
import type { Runner } from "../core/run";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import { claimDocument } from "./runtime-claim-factories";
import { claimRef, CLAIM_REFS } from "../claims/remote-payload";
import { gitRemotePort, type RemotePort } from "../claims/remote-take";
import { gitAt } from "../core/git";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { remotePortContract } from "./remote-port-contract";
import { ownershipChecks } from "./managed-ownership-remote";
import { releaseRecoveryChecks } from "./claims-release-recovery";
import { checkUpgradeClaims, checkRetainedReceipt } from "./upgrade-claims";

describe("compatible writer update", () => {
  let repo: TestRepo;
  let second: WorkingCopy;
  beforeAll(() => {
    repo = repoWithOrigin("spec-upgrade-claims-");
    second = repo.clone("receipt");
  });
  afterAll(() => repo.cleanup());
  test("preserves interrupted and mirrored claims until the exact owner drains, then rejects stale releases", async () => {
    await checkUpgradeClaims(repo, isolatedRunner);
  }, 90_000);
  test("a retained native receipt still holds the contract after release", async () => {
    await checkRetainedReceipt(second, isolatedRunner);
  }, 45_000);
});

describe("handoff release recovery", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = repoWithOrigin("spec-release-");
    repo.git("checkout", "-q", "-b", "feat/alpha");
    repo.commitAll("work");
    repo.git("push", "-q", "origin", "feat/alpha");
  });
  afterAll(() => repo.cleanup());
  releaseRecoveryChecks(() => repo, isolatedRunner);
});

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

describe("qualified claims on separate clones", () => {
  let repo: TestRepo;
  let desktop: WorkingCopy;
  let sibling: WorkingCopy;
  let neighbor: WorkingCopy;
  let other: string;
  const ref = claimRef("alpha", "1");
  const first = () => claimDeps(repo.dir, isolatedRunner);
  const second = () => ({ ...claimDeps(desktop.dir, isolatedRunner), holder: { ...holder, host: "desktop" } });
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("for-each-ref", "--format=%(objectname)", ref);
  const file = () => join(repo.dir, claimPath);
  const clear = () => {
    origin("update-ref", "-d", ref);
    for (const copy of [repo, desktop]) rmSync(join(copy.dir, claimPath), { force: true });
    repo.git("remote", "set-url", "origin", repo.origin);
  };
  beforeAll(() => {
    repo = repoWithOrigin("spec-managed-origin-");
    desktop = repo.clone("desktop");
    sibling = repo.addWorktree("other/worker", "feat/other");
    neighbor = repo.addWorktree("neighbor", "feat/neighbor");
    other = join(repo.root, "other", "origin.git");
    repo.git("init", "-q", "--bare", other);
  });
  afterAll(() => repo.cleanup());

  ownershipChecks(() => ({ dir: repo.dir, desktop: desktop.dir, runner: isolatedRunner, tip, clear }));
  test.each(["resumed owner", "lost coverage", "branch change", "changed holder", "existing lock"])(
    "%s blocks publication under the local claim lock", async (event) => {
      clear();
      await checkPublicationRace(repo.dir, isolatedRunner, tip, event);
    });

  test("a remote namesake cannot claim or release; displaced release deletes only the old local copy", async () => {
    clear();
    expect(await manageClaim(repo.dir, take, first())).toEqual({ ok: true, value: "taken" });
    const initial = await preview(repo.dir, first());
    expect(initial.local?.record.originClaimSha).toBe(tip());
    expect(await manageClaim(repo.dir, take, first())).toEqual({ ok: true, value: "already-yours" });
    expect((await manageClaim(desktop.dir, take, second())).ok).toBe(false);
    const expected = await preview(desktop.dir, second());
    expect(await manageClaim(desktop.dir, releaseOf(expected), second())).toEqual({ ok: true, value: "unheld" });
    const takeover = { ...target, action: "takeover", expected } as const;
    expect(await manageClaim(desktop.dir, takeover, second())).toEqual({ ok: true, value: "taken" });
    const winner = tip();
    expect(winner).not.toBe(initial.remote?.sha);
    expect((await manageClaim(desktop.dir, takeover, second())).ok).toBe(false);
    expect(await manageClaim(repo.dir, releaseOf(initial), first())).toEqual({ ok: true, value: "displaced" });
    expect(existsSync(file())).toBe(false);
    expect(tip()).toBe(winner);
    const current = await preview(desktop.dir, second());
    expect(await manageClaim(desktop.dir, releaseOf(current), second())).toEqual({ ok: true, value: "released" });
    expect(tip()).toBe("");
  });

  test("changed or missing ref, origin, push URL and rewrite rules preserve local evidence", async () => {
    clear();
    expect((await manageClaim(repo.dir, take, first())).ok).toBe(true);
    const release = releaseOf(await preview(repo.dir, first()));
    const bytes = readFileSync(file(), "utf8");
    const previous = tip();
    origin("update-ref", "-d", ref);
    expect((await manageClaim(repo.dir, release, first())).ok).toBe(false);
    origin("update-ref", ref, previous);
    for (const key of ["remote.origin.pushurl", "remote.origin.url", "url.other.pushInsteadOf", "url.other.insteadOf"]) {
      repo.git("config", "--add", key, join(repo.root, "unused"));
      expect((await manageClaim(repo.dir, release, first())).ok).toBe(false);
      repo.git("config", "--unset", key, "unused$");
    }
    repo.git("remote", "set-url", "origin", "file://" + repo.origin);
    expect((await manageClaim(repo.dir, release, first())).ok).toBe(false);
    expect(readFileSync(file(), "utf8")).toBe(bytes);
    expect(tip()).toBe(previous);
  });

  test("the same relative URL in linked worktrees only shares a key for the same physical origin", () => {
    clear();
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

  test.each(["path", "file"])("a retargeted %s symlink cannot redirect a pending claim push", async (transport) => {
    clear();
    const alias = join(repo.root, "origin alias-" + transport);
    symlinkSync(repo.origin, alias);
    repo.git("remote", "set-url", "origin", transport === "file" ? pathToFileURL(alias).href : alias);
    const runner: Runner = { run(argv, options) {
      if (argv[1] === "push") {
        rmSync(alias);
        symlinkSync(other, alias);
      }
      return isolatedRunner.run(argv, options);
    } };
    expect((await manageClaim(repo.dir, take, claimDeps(repo.dir, runner))).ok).toBeFalse();
    expect(repo.git("--git-dir", other, "for-each-ref", "--format=%(objectname)", ref)).toBe("");
    expect(tip()).not.toBe("");
    expect(existsSync(file())).toBeFalse();
  });

  test("loss of lease after push reports failure, then the exact holder can recover", async () => {
    clear();
    const deps = { ...first(), verifyLease: () => tip()
      ? { ok: false as const, reason: "lease lost" } : { ok: true as const, value: true as const } };
    expect((await manageClaim(repo.dir, take, deps)).ok).toBe(false);
    expect(existsSync(file())).toBe(false);
    const sha = tip();
    expect(sha).not.toBe("");
    expect(await manageClaim(repo.dir, take, first())).toEqual({ ok: true, value: "recovered" });
    expect((await preview(repo.dir, first())).local?.record.originClaimSha).toBe(sha);
  });

  test("an explicit legacy takeover retains remote extensions and the bound Claude identity", async () => {
    clear();
    const legacy = { ...target, sessionId: "legacy", holder, workspace: "/elsewhere", claimedAt: "then", future: { keep: true } };
    const old = origin("commit-tree", origin("rev-parse", "HEAD^{tree}"), "-m", JSON.stringify(legacy));
    origin("update-ref", ref, old);
    const expected = await preview(repo.dir, first());
    expect((await manageClaim(repo.dir, take, first())).ok).toBe(false);
    const takeover = { ...target, action: "takeover", expected } as const;
    expect(await manageClaim(repo.dir, takeover, first())).toEqual({ ok: true, value: "taken" });
    const next = await preview(repo.dir, first());
    expect(next.remote?.document.record).toMatchObject({
      future: legacy.future, takenFrom: { id: "legacy", source: { runtime: "claude" }, holder },
    });
  });

  test("late replacement before release push survives the lease and a late replacement after take blocks the mirror", async () => {
    clear();
    const changed = { ...claimDocument().record, holder, schemaVersion: 99 };
    const newer = origin("commit-tree", origin("rev-parse", "HEAD^{tree}"), "-m", JSON.stringify(changed));
    const racing = (before: boolean): Runner => ({ run(argv, options) {
      if (argv[1] === "push" && before) origin("update-ref", ref, newer);
      const result = isolatedRunner.run(argv, options);
      if (argv[1] === "push" && !before) origin("update-ref", ref, newer);
      return result;
    } });
    expect((await manageClaim(repo.dir, take, claimDeps(repo.dir, racing(false)))).ok).toBe(false);
    expect(existsSync(file())).toBe(false);
    expect(tip()).toBe(newer);
    expect((await manageClaim(repo.dir, take, first())).ok).toBe(false);
    clear();
    expect((await manageClaim(repo.dir, take, first())).ok).toBe(true);
    const bytes = readFileSync(file(), "utf8");
    const release = releaseOf(await preview(repo.dir, first()));
    expect((await manageClaim(repo.dir, release, claimDeps(repo.dir, racing(true)))).ok).toBe(false);
    expect(tip()).toBe(newer);
    expect(readFileSync(file(), "utf8")).toBe(bytes);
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
