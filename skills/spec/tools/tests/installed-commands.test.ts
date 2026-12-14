import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { installedCommand, installedPath } from "./installed-commands";
import { createTree } from "./tree";

test("without an Apple Git selection, keep the original search path behind fixture commands", () => {
  expect(installedPath("/fixture/bin", null)).toBe("/fixture/bin:" + process.env.PATH);
});

test("a later failure shim wins without overwriting the selected Git", () => {
  const tree = createTree();
  try {
    const selected = tree.write("selected/git", "#!/bin/sh\nexit 0\n");
    chmodSync(selected, 0o755);
    const bin = join(tree.root, "bin");
    mkdirSync(bin);
    const PATH = installedPath(bin, selected);
    expect(realpathSync(Bun.which("git", { PATH })!)).toBe(realpathSync(selected));
    const shim = tree.write("bin/git", "#!/bin/sh\nexit 99\n");
    chmodSync(shim, 0o755);
    expect(Bun.which("git", { PATH })).toBe(shim);
    expect(readFileSync(selected, "utf8")).toBe("#!/bin/sh\nexit 0\n");
  } finally { tree.cleanup(); }
});

test("installed command stubs require exact arguments and preserve JSON literally", () => {
  const tree = createTree();
  try {
    const response = { path: "folder's $HOME/`echo test`/%s/\\\n" };
    for (const [name, args] of [
      ["claude", ["plugin", "list", "--json"]],
      ["codex", ["app-server", "daemon", "version"]],
    ] as const) {
      installedCommand(tree.root, name, response);
      const invoke = (...argv: string[]) => Bun.spawnSync([join(tree.root, name), ...argv]);
      const ok = invoke(...args);
      expect(ok.exitCode).toBe(0);
      expect(ok.stdout.toString()).toBe(JSON.stringify(response) + "\n");
      expect(invoke(args.join(" ")).exitCode).toBe(99);
      expect(invoke(...args, "extra").exitCode).toBe(99);
      expect(invoke(args[0], "wrong", args[2]).exitCode).toBe(99);
    }
  } finally { tree.cleanup(); }
});
