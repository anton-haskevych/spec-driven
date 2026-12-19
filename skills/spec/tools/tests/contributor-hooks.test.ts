import { expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { feedback } from "../../../../scripts/contributor-checks";
import { createTree } from "./tree";

test("project edit hooks report changed destinations only, from nested directories on either host", async () => {
  const tree = createTree();
  try {
    tree.write(".git/HEAD", "");
    const root = realpathSync(tree.root);
    const folder = "skills/spec/tools/core";
    const cwd = join(root, folder);
    const bad = "function parse(s: string) { try { return JSON.parse(s) } catch { return undefined } }";
    tree.write(folder + "/moved.ts", bad);
    tree.write(folder + "/old.ts", bad);
    const event = { cwd, hook_event_name: "PostToolUse" };
    const edit = (file_path: string) => feedback(root, { ...event, tool_name: "Edit", tool_input: { file_path } });
    const patch = (command: string) => feedback(root, { ...event, tool_name: "apply_patch",
      tool_input: { command: "*** Begin Patch\n" + command + "\n*** End Patch" } });
    const expected = { hookSpecificOutput: { hookEventName: "PostToolUse",
      additionalContext: folder + "/moved.ts:1 Use parseJson from core/json" } };
    expect(JSON.parse(await edit("moved.ts") ?? "{}")).toEqual(expected);
    expect(JSON.parse(await patch("*** Update File: old.ts\n*** Move to: moved.ts") ?? "{}")).toEqual(expected);
    expect(await patch("*** Delete File: old.ts")).toBeUndefined();
    expect(await edit(realpathSync(tree.write("src/moved.ts", bad)))).toBeUndefined();
    expect(await edit(realpathSync(tree.write(folder + "/other.ts", "")))).toBeUndefined();
    symlinkSync(join(cwd, "old.ts"), join(cwd, "link.ts"));
    expect(await edit("link.ts")).toBeUndefined();
    tree.write(folder + "/nested/.git/HEAD", "");
    expect(await edit(realpathSync(tree.write(folder + "/nested/copy.ts", bad)))).toBeUndefined();
    const many = Array.from({ length: 20 }, (_, i) => bad.replace("parse(", "parse" + i + "(")).join("\n");
    const message = await edit(realpathSync(tree.write(folder + "/many.ts", many)));
    expect(JSON.parse(message!).hookSpecificOutput.additionalContext.split("\n")).toHaveLength(3);
  } finally { tree.cleanup(); }
});
