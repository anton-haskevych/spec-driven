import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { DAILY, SOON } from "../sync/settle-ending";
import { stillPublished } from "../sync/live-policy";
import { answerBook } from "../plan/git-answers";
import { originPorts, fakeOrigin } from "./fake-origin";
import { hubFolder, valueOf } from "./hub-fixture";
import { upkeepOn, type UpkeepPorts } from "../sync/keep-current";

const sha = "a".repeat(40);
const git = (stdout: string, code = 0) => gitAt("/repo", { run: () => ({ stdout, code, stderr: "" }) });

test("a changed path is a NUL-delimited name, including newlines and both sides of a rename", () => {
  const changedPaths = (from: ReturnType<typeof git>, commit: string) => answerBook(from, { name: "main", rev: sha }, () => "not needed").asking().changedPaths(commit);
  expect(changedPaths(git("infra/a\nb\0app/b\0"), sha)).toEqual(["app/b", "infra/a\nb"]);
  expect(changedPaths(git("app/b\0infra/a"), sha)).toBe("unknown");
  expect(changedPaths(git("app/b\0", 1), sha)).toBe("unknown");
  expect(changedPaths(git("app/b\0\ufffd\0"), sha)).toBe("unknown");
});

test("an old published policy cannot authorize the record retry", () => {
  const main = { name: "main", tip: sha };
  const listed = `ref: refs/heads/main\tHEAD\n${sha}\tHEAD\n`;
  expect(stillPublished(git(listed), main)).toBeTrue();
  expect(stillPublished(git(listed, 1), main)).toBeFalse();
  expect(stillPublished(git(listed.replace("main", "next")), main)).toBeFalse();
  expect(stillPublished(git(listed.replace(sha, "b".repeat(40))), main)).toBeFalse();
});

test("fresh PRs after a failed Git round never authorize settlement, and a deferred reason stays readable", async () => {
  using folder = hubFolder();
  let at = 100000, started = 0, calls = 0;
  const ports = originPorts(fakeOrigin(), () => at), remote = ports.remote;
  const upkeep = upkeepOn(folder.open(), "p", { ...ports, remote: async known => at === 100000 ? { ok: false, reason: "offline" } : remote(known),
    settleSoon: () => void started++, settle: async () => { calls++; return { end: "waits", why: "release pending", again: SOON }; } });
  await upkeep.refresh({ every: 0 });
  await upkeep.settle();
  expect({ started, calls }).toEqual({ started: 0, calls: 0 });
  at += 80000;
  await upkeep.refresh({ every: 0 });
  expect({ started, calls }, "whoever found the news doesn't settle it").toEqual({ started: 1, calls: 0 });
  await upkeep.settle();
  expect(valueOf(upkeep.freshness()).releaseProblem).toBe("release pending");
});

test("while one session settles, another leaves it alone, and the next one settles again", async () => {
  using folder = hubFolder();
  let at = 100000, calls = 0;
  const running = Promise.withResolvers<void>();
  const ports: UpkeepPorts = { ...originPorts(fakeOrigin(), () => at), settle: async () => { calls++; await running.promise; return { end: "finished", again: DAILY }; } };
  const one = upkeepOn(folder.open(), "p", ports), other = upkeepOn(folder.open(), "p", ports);
  await one.refresh({ every: 0 });
  const first = one.settle();
  at += 120_000;
  await Promise.race([other.settle(), Bun.sleep(200)]);
  expect(calls).toBe(1);
  running.resolve();
  await first;
  await other.settle();
  expect(calls).toBe(2);
});
