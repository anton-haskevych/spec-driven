import type { Runner } from "../core/run";
import { gitStub, STUB_ORIGIN } from "./stub-runner";
import { RECORD_TRACKING_REF } from "../record/layout";

export function documents(folder: string, head: string, base: string) {
  const path = "docs/specs/alpha/design.md",
    commonDir = folder + "/.git";
  const line = (stdout: string) => ({ stdout: stdout + "\n" });
  const origin = line(STUB_ORIGIN);
  const stub = gitStub({
    commonDir,
    branch: "main",
    head,
    answers: [
      [["git", "remote", "get-url", "--all", "origin"], origin],
      [["git", "remote", "get-url", "--push", "--all", "origin"], origin],
      [["git", "config", "--get-all", "remote.origin.url"], origin],
      [["git", "symbolic-ref", "-q", "--no-recurse", "HEAD"], line("refs/heads/main")],
      [["git", "symbolic-ref", "-q", "HEAD"], line("refs/heads/main")],
      [["git", "symbolic-ref", "-q", "refs/remotes/origin/HEAD"], line("refs/remotes/origin/main")],
      [["git", "rev-parse", "--verify", "HEAD^{commit}"], line(head)],
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], line(base)],
      [["git", "--no-replace-objects", "merge-base", head, base], line(base)],
      // Its specs come from the folder.
      [["git", "merge-base", "--is-ancestor", "m", base], { code: 1 }],
      [["git", "cat-file", "-e", "m^{commit}"], { code: 1 }],
      [["git", "rev-parse", "--show-prefix"], { code: 1 }],
      [["git", "--no-replace-objects", "diff", "--name-only", "--no-renames", "-z", base, head], { stdout: path + "\0" }],
      ...[head, base].flatMap(
        ref =>
          [
            [["git", "--literal-pathspecs", "ls-tree", "-d", "-z", "--name-only", ref, "--"], { stdout: "docs\0" }],
            [
              ["git", "--literal-pathspecs", "ls-tree", "-d", "-z", "--name-only", ref, "--", "docs/specs/alpha", "docs/docs/specs/alpha"],
              { stdout: "docs/specs/alpha\0" },
            ],
          ] as const,
      ),
      [["git", "--literal-pathspecs", "ls-tree", "-z", head, "--", path], { stdout: "100644 blob " + head + "\t" + path + "\0" }],
      [["git", "symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF], { code: 1 }],
      [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF], {}],
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${folder}\nHEAD ${head}\nbranch refs/heads/main\n\n` }],
    ],
  });
  const network: string[] = [],
    refs = new Map<string, string>();
  const runner: Runner = {
    run(argv, options) {
      if (["ls-remote", "fetch", "push"].includes(argv[1]!) || argv[0] === "gh") network.push(argv.join(" "));
      if (argv[1] === "update-ref" && argv.includes("--stdin")) {
        for (const line of options?.stdin?.trim().split("\n") ?? []) {
          const [op, ref, sha] = line.split(" ");
          if (op === "verify" && refs.get(ref!) !== sha) return { code: 1, stdout: "", stderr: "missing pin" };
          if (op === "create" || op === "update") refs.set(ref!, sha!);
          if (op === "delete") refs.delete(ref!);
        }
        return { code: 0, stdout: "", stderr: "" };
      }
      return stub.run(argv, options);
    },
  };
  const revert = "e".repeat(40);
  return { runner, network, refs, path, revert, reverted: undo(runner, head, base, revert, path), ...arriving(runner, head, base, revert, path) };
}

function arriving(runner: Runner, head: string, base: string, revert: string, path: string) {
  const pushes: string[] = [];
  const replacement = "f".repeat(40);
  let staged = "",
    merged = "";
  let remote = base,
    tracking = base,
    lost = false;
  const delivery: Runner = {
    run(argv, options) {
      const [, command, action] = argv;
      const reply = (stdout = "", code = 0) => ({ stdout, code, stderr: "" });
      if (command === "ls-remote") return lost ? reply("", 128) : reply(remote + "\trefs/heads/main");
      if (command === "fetch" || command === "check-ref-format") return reply();
      if (command === "symbolic-ref" && argv.at(-1) === "refs/remotes/origin/main") return reply("", 1);
      if (command === "rev-parse" && argv.at(-1) === "refs/remotes/origin/main^{commit}") return reply(tracking);
      if (command === "rev-parse" && argv.at(-1)?.startsWith("HEAD")) return reply("d".repeat(40));
      if (command === "update-ref" && argv[3] === "refs/remotes/origin/main") {
        tracking = argv[4]!;
        return reply();
      }
      if (command === "--no-replace-objects" && action === "merge-base") {
        return reply("", argv.at(-2) === revert || (argv.at(-2) === head && argv.at(-1) === base) ? 1 : 0);
      }
      if (command === "--literal-pathspecs" && action === "ls-tree" && argv[3] === "-z") {
        const blob = argv[4] === head ? head : base;
        return reply("100644 blob " + blob + "\t" + path + "\0");
      }
      if (command === "read-tree") return reply();
      if (command === "update-index") {
        staged = options?.stdin ?? "";
        return reply();
      }
      if (command === "write-tree") return reply(staged.split(" ")[2]?.split("\t")[0]);
      if (command === "commit-tree") return reply(argv.at(-1)?.startsWith("docs(spec)") ? replacement : argv[2]);
      if (command === "merge-tree") {
        merged = argv.at(-1)!;
        return reply(merged + "\0");
      }
      if (command === "--no-replace-objects" && action === "diff") return reply(path + "\0");
      if (command === "--no-replace-objects" && action === "log") return reply(base + "\0:100644 100644 a b M\0" + path + "\0");
      if (command === "-c" && argv.includes("log")) return reply("\0" + head + "\0" + base + "\0save\0");
      if (command === "push") {
        pushes.push(argv.at(-1)!);
        remote = argv.at(-1)!.split(":")[0]!;
        if (remote === replacement) return reply(" \tlocal:refs/heads/main\tupdated");
        lost = true;
        return reply("", 128);
      }
      return runner.run(argv, options);
    },
  };
  return {
    contents: () => (remote === replacement ? merged : remote),
    delivery,
    pushes,
    reconnect() {
      lost = false;
    },
  };
}

function undo(runner: Runner, head: string, base: string, revert: string, path: string): Runner {
  return {
    run(argv, options) {
      const [, command, action] = argv;
      const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
      if (command === "rev-parse" && argv.at(-1)?.startsWith("HEAD")) return ok(revert);
      if (command === "--no-replace-objects" && action === "merge-base") return ok(argv.includes("--is-ancestor") ? "" : base);
      if (command === "--no-replace-objects" && action === "diff") return ok(argv.includes(head) ? path + "\0" : "");
      return runner.run(
        argv.map(arg => (arg === revert ? head : arg)),
        options,
      );
    },
  };
}
