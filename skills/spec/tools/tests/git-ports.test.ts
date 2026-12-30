import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { localGitAt, localGitReaders } from "../core/local-git";
import { remoteGit } from "../core/remote-git";
import { asyncStubRunner, stubRunner } from "./stub-runner";

const LIMIT = { timeoutMs: 1000 };

test("a local port runs listed verbs with Git's own options in front, and never reaches the network", () => {
  const seen: (Record<string, string | undefined> | undefined)[] = [];
  const stub = stubRunner([[["git", "--no-replace-objects", "rev-parse"], { stdout: "abc\n" }]]);
  const git = localGitAt("/project", { run: (argv, options) => { seen.push(options?.env); return stub.run(argv, options); } });
  expect(git.out("rev-parse", ["HEAD"], { git: ["--no-replace-objects"] })).toEqual({ ok: true, value: "abc" });
  expect(stub.calls).toEqual([["git", "--no-replace-objects", "rev-parse", "HEAD"]]);
  expect(seen[0]?.GIT_ALLOW_PROTOCOL).toBe("");
});

test("what a port can't do doesn't compile", () => {
  const git = gitAt("/project", stubRunner([]));
  const local = localGitAt("/project", stubRunner([])), remote = remoteGit(git);
  // @ts-expect-error A local port has no push.
  local.run("push", ["origin", "main"]);
  // @ts-expect-error A local port has no fetch.
  local.out("fetch");
  // @ts-expect-error Git's words go to a listed verb, not in one list.
  local.run(["push"]);
  // @ts-expect-error A Git that can do everything isn't a local port.
  const passed: typeof local = git;
  // @ts-expect-error A remote port has named actions only.
  expect(remote.run).toBeUndefined();
  // @ts-expect-error A call to the remote says how long it may take.
  remote.listRefs(["refs/heads/main"]);
  expect(passed).toBe(git as never);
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
