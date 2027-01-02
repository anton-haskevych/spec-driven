import type { Contained } from "../plan/delivery-history";
import { expect, test } from "bun:test";
import { hubFolder } from "./hub-fixture";
import { observeReleases } from "../sync/release-observe";
import { releaseGitHub } from "../pr/release-github";

const sha = (n: number) => n.toString(16).padStart(40, "0");
const merges = Array.from({ length: 11 }, (_, i) => ({ number: i + 1, head: sha(30 + i), mergedSha: sha(i + 1), tasks: ["1.1"] }));
const HOUR = 60 * 60_000;
const at = Date.parse("2026-12-26T01:00:00Z");
const time = "2026-12-26T00:00:00Z";
const run = { id: 1, workflow: 2, name: "Deploy", started: at - 10, result: "failure" as const, branch: "main", sha: sha(1) };

test("observers share one round, rotate past ten failing releases and reuse settled evidence", async () => {
  using folder = hubFolder();
  const hub = folder.open(), other = folder.open();
  const asked: string[] = [];
  const github: ReturnType<typeof releaseGitHub> = {
    mergeDetails: async () => ({ time }),
    runs: async sha1 => { asked.push(sha1); return sha1 === sha(11) ? [] : [{ ...run, sha: sha1 }]; },
    successes: async () => [],
  };
  const round = (when: number, db = hub) => observeReleases({ hub: db, project: "p", github, contains: () => "yes", now: () => when }, merges);
  await Promise.all([round(at), round(at, other)]);
  expect(asked).toHaveLength(10);
  expect(new Set(asked).size).toBe(10);
  const second = await round(at, other);
  expect(asked).toHaveLength(11);
  expect(second?.checks.get(sha(11))?.settled).toBeTrue();
  expect(second?.checks.get(sha(1))?.reason).toContain("Deploy");
  await round(second!.next!, other);
  expect(asked).toHaveLength(21);
  expect(asked.filter(id => id === sha(11))).toHaveLength(1);
});

test("missing runs cannot erase a failure, and recovery needs proven ancestry", async () => {
  using folder = hubFolder();
  const hub = folder.open();
  let missing = false, contains: Contained = "unknown";
  const github = {
    mergeDetails: async () => ({ time }),
    runs: async () => missing ? [] : [run],
    successes: async () => [{ ...run, id: 2, sha: sha(2), started: at, result: "success" as const }],
  };
  const round = async (n: number) => (await observeReleases({ hub, project: "p", github, contains: () => contains, now: () => at + n * HOUR }, [merges[0]!]))?.checks.get(sha(1));
  expect((await round(-1))?.reason, "nobody knows whether the later run has it").toBe("release evidence unavailable");
  contains = "no";
  expect((await round(0))?.reason).toContain("Deploy");
  missing = true;
  expect((await round(1))?.settled).toBeFalse();
  missing = false;
  contains = "yes";
  expect((await round(2))?.settled).toBeTrue();
});

test("the newest later run that has the merge decides, and the older ones aren't asked about", async () => {
  using folder = hubFolder();
  const asked: string[] = [], runs = Array.from({ length: 50 }, (_, n) => ({ ...run, id: n + 2, sha: sha(100 + n), started: at + n, result: "success" as const }));
  const seen = await observeReleases({ hub: folder.open(), project: "p", now: () => at + HOUR, contains: (_, next) => { asked.push(next); return next === sha(149) ? "no" : "yes"; }, github: {
    mergeDetails: async () => ({ time }),
    runs: async () => [run, { ...run, id: 99, started: at + 20 }],
    successes: async () => runs,
  } }, [merges[0]!]);
  expect(seen?.checks.get(sha(1))?.settled).toBeTrue();
  expect(asked).toEqual([sha(149), sha(148)]);
});

test("each release has its own time, and the earliest one is the next look", async () => {
  using folder = hubFolder();
  const hub = folder.open(), [stuck, fresh, manual] = merges, start = at + 50 * HOUR;
  const mergedAt = new Map([[stuck!.number, at], [fresh!.number, start - 60_000], [manual!.number, start - 60_000]]);
  let asked: string[] = [], now = start, isHeld = true;
  const look = async () => {
    asked = [];
    const seen = await observeReleases({ hub, project: "p", contains: () => "no", now: () => now, github: {
      mergeDetails: async ({ number }) => ({ time: new Date(mergedAt.get(number)!).toISOString(), files: ["app.ts"] }),
      runs: async (commit) => { asked.push(commit); return [{ ...run, sha: commit, result: commit === fresh!.mergedSha ? "pending" as const : "failure" as const }]; },
      successes: async () => [],
    } }, [stuck!, fresh!, manual!], { paths: true, hold: (commit) => isHeld && commit === manual!.mergedSha ? "awaiting manual release" : undefined });
    return seen!.next! - now;
  };
  expect(await look()).toBe(30_000);
  expect(asked).toEqual([stuck!.mergedSha, fresh!.mergedSha]);
  expect(await look(), "nothing is due").toBe(30_000);
  expect(asked).toEqual([]);
  now += 30_000;
  await look();
  expect(asked).toEqual([fresh!.mergedSha]);
  isHeld = false;
  await look();
  expect(asked, "nobody asked about it while it was held").toEqual([manual!.mergedSha]);
  now -= 2 * HOUR;
  await look();
  expect(asked, "the clock was set back").toHaveLength(3);
});
