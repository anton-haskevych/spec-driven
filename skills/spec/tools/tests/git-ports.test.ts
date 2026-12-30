import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { localGitReaders } from "../core/local-git";
import { remoteGit } from "../core/remote-git";
import { asyncStubRunner, stubRunner } from "./stub-runner";

const LIMIT = { timeoutMs: 1000 };

test("what a port can't do doesn't compile", () => {
  const git = gitAt("/project", stubRunner([])), remote = remoteGit(git), words: string[] = ["push"];
  // @ts-expect-error A push goes through RemoteGit.
  git.run(["push", "origin", "main"]);
  // @ts-expect-error So does a fetch behind Git's own options.
  git.out(["--no-replace-objects", "fetch"]);
  // @ts-expect-error And behind one that has a value.
  git.out(["-c", "a=b", "fetch"]);
  // @ts-expect-error Most of what `git remote` does asks the remote.
  git.run(["remote", "show", "origin"]);
  // @ts-expect-error Nobody can tell where words in a variable lead.
  git.run(words);
  git.run(["-c", "a=b", "--no-replace-objects", "rev-parse", ...words]);
  git.out(["remote", "get-url", "origin"]);
  // @ts-expect-error A remote port has named actions only.
  expect(remote.run).toBeUndefined();
  // @ts-expect-error A call to the remote says how long it may take.
  remote.listRefs(["refs/heads/main"]);
});

test("listed refs come back by name, and a remote that didn't answer isn't an empty one", () => {
  const answer = (stdout: string, code = 0) => remoteGit(gitAt("/project", stubRunner([[["git", "ls-remote", "--refs", "origin", "refs/heads/*"], { stdout, code, stderr: "fatal: no route" }]])));
  expect(answer("aaa\trefs/heads/main\nbbb\trefs/heads/next\n").listRefs(["refs/heads/*"], LIMIT))
    .toEqual({ ok: true, value: new Map([["refs/heads/main", "aaa"], ["refs/heads/next", "bbb"]]) });
  expect(answer("").listRefs(["refs/heads/*"], LIMIT)).toEqual({ ok: true, value: new Map() });
  expect(answer("", 128).listRefs(["refs/heads/*"], LIMIT)).toMatchObject({ ok: false });
});

test("local readers refuse other programs on both runners and never start them", async () => {
  const runner = stubRunner([[["gh"], {}]]), asyncRunner = asyncStubRunner([[["gh"], {}]]);
  const readers = localGitReaders({ runner, asyncRunner });
  expect(readers.runner.run(["gh", "pr", "list"]).code).toBe(1);
  expect((await readers.asyncRunner.run(["gh", "pr", "list"])).code).toBe(1);
  expect([...runner.calls, ...asyncRunner.calls]).toEqual([]);
});
