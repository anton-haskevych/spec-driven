import { Lang, parse } from "@ast-grep/napi";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import { launchPrompt } from "../runtime/codex/launch";
import { assignmentCommand } from "../runtime/codex/review-assignment";
import { startFixture } from "./codex-worker-start-fixture";
import { unwrap } from "./crew-tick-fixture";
import { managedResult } from "./managed-review-origin-fixture";
import { createTree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const native = "skills/spec/tools/runtime/codex/";
const promptScripts = (text: string) => text.match(/\S+\.(?:[cm]?[jt]sx?|sh|py)\b/g) ?? [];

function packaged(file: string) {
  const path = join(root, file);
  expect(realpathSync(path)).toBe(path);
  return readFileSync(path, "utf8");
}

function packagedCommand(file: string) {
  const program = parse(Lang.TypeScript, packaged(file)).root();
  expect(program.find("if (import.meta.main) { $$$ }"), file).toBeTruthy();
  return file;
}

test("each interactive prompt selects only its assigned packaged receiver", () => {
  const controller = packagedCommand(native + "interactive-controller.ts");
  const receiver = native + "interactive-receiver.ts";
  expect(new Bun.Transpiler({ loader: "ts" }).scan(packaged(receiver)).exports).toContain("receiveInteractiveLaunch");
  const target: InteractiveTarget = {
    mode: "execute", spec: "alpha", phase: "1", group: "default", branch: "feat/alpha", cwd: "/work",
    commit: "a".repeat(40), installation: {
      source: LOCAL_CODEX, root: "/plugin", skill: "/plugin/skills/spec/SKILL.md", revision: "sha256:" + "c".repeat(64), version: "1.2.3",
    },
  };
  const babysit: InteractiveTarget = { ...target, mode: "babysit", phase: "default", prNumber: 7, hold: false };
  for (const plan of [target, { ...babysit, hold: true }]) {
    const text = launchPrompt(plan);
    expect(promptScripts(text)).toEqual([controller]);
    expect(text).toContain(controller + " with the single argument receive");
  }
  for (const plan of [babysit, { ...target, mode: "resume" } as const]) {
    const text = launchPrompt(plan);
    expect(promptScripts(text)).toEqual([receiver]);
    expect(text).toContain("receiveInteractiveLaunch()");
  }
});

test.each(["execute", "babysit"])("reserved %s workers use the selected skill without a separate script", async mode => {
  const tree = createTree();
  try {
    const f = await startFixture(tree, mode === "babysit");
    unwrap(await f.start());
    const turn = f.calls.find(call => call.method === "turn/start");
    if (!turn) throw Error("Missing worker input");
    expect(promptScripts(turn.input[0].text)).toEqual([]);
    expect(turn.input[1]).toEqual({ type: "skill", name: "spec", path: "/plugin/skills/spec/SKILL.md" });
  } finally { tree.cleanup(); }
});

test("local and managed review seats receive their distinct packaged commands", async () => {
  const tree = createTree();
  try {
    const local = join(root, packagedCommand(native + "review-assignment.ts"));
    const managed = join(root, packagedCommand(native + "managed-review-assignment.ts"));
    const digest = expect.stringMatching(/^[a-f0-9]{64}$/);
    const f = await managedResult(tree, false, "plan", true);
    expect(f.panel.reports).toHaveLength(f.assignments.size);
    for (const { role, delivery } of f.panel.reports) {
      if (typeof delivery?.command !== "string") throw Error("Missing command for " + role);
      const seat = role.replaceAll("-", "_");
      const command = assignmentCommand(f.panel.panel.pickup, seat, { context: f.context });
      expect(command.split(" ")).toEqual([process.execPath, local, seat, expect.stringMatching(/^[\w-]+$/)]);
      expect(delivery.command.split(" ")).toEqual([process.execPath, managed, seat, digest, digest, digest]);
    }
  } finally { tree.cleanup(); }
});
