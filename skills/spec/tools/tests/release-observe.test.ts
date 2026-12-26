import { expect, test } from "bun:test";
import { hubFolder } from "./hub-fixture";
import { observeReleases } from "../sync/release-observe";
import { releaseGitHub } from "../pr/release-github";

const sha = (n: number) => n.toString(16).padStart(40, "0");
const merges = Array.from({ length: 11 }, (_, i) => ({ number: i + 1, head: sha(30 + i), mergedSha: sha(i + 1), tasks: ["1.1"] }));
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
  const round = (when: number, db = hub) => observeReleases({ hub: db, project: "p", at: when, github, contains: () => true, now: () => when }, merges);
  await Promise.all([round(at), round(at, other)]);
  expect(asked).toHaveLength(10);
  expect(new Set(asked).size).toBe(10);
  await round(at, other);
  expect(asked).toHaveLength(10);
  const next = await round(at + 30000);
  expect(next?.get(sha(11))?.settled).toBeTrue();
  expect(next?.get(sha(1))?.reason).toContain("Deploy");
  await round(at + 60000, other);
  expect(asked.filter(id => id === sha(11))).toHaveLength(1);
});

test("missing runs cannot erase a failure, and recovery needs proven ancestry", async () => {
  using folder = hubFolder();
  const hub = folder.open();
  let missing = false, contains = false;
  const github = {
    mergeDetails: async () => ({ time }),
    runs: async () => missing ? [] : [run],
    successes: async () => [{ ...run, id: 2, sha: sha(2), started: at, result: "success" as const }],
  };
  const round = async (n: number) => (await observeReleases({ hub, project: "p", at: at + n, github, contains: () => contains, now: () => at + n }, [merges[0]!]))?.get(sha(1));
  expect((await round(0))?.reason).toContain("Deploy");
  missing = true;
  expect((await round(1))?.settled).toBeFalse();
  missing = false;
  contains = true;
  expect((await round(2))?.settled).toBeTrue();
});
