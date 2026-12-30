import { expect, test } from "bun:test";
import { join } from "node:path";
import { phaseBlock } from "../context/phase-block";
import { phaseText } from "../crew/phase-text";
import { phaseFileText } from "../phases/template";
import { joinedSpecState } from "../plan/state-source";
import { phaseDoc, specDoc } from "./record-factories";
import { createTree } from "./tree";

const file = "phases/phase-2-days.md";
const template = phaseFileText({ id: "2", title: "Days", edges: {}, onBoard: true });

test("the text of a phase comes from the first place where somebody wrote it, else from the board alone", () => {
  const tree = createTree();
  try {
    const committed: Record<string, string> = {};
    const runner = { run: (args: readonly string[]) => {
      const text = args[1] === "show" ? committed[args[2]!.split(":")[0]!] : undefined;
      return { code: text === undefined ? 128 : 0, stdout: text ?? "", stderr: "" };
    } };
    const spec = { name: "alpha", dir: join(tree.root, "docs/specs/alpha") };
    const read = () => phaseText(spec, { root: tree.root, runner, file, from: ["start", "origin/main"] });
    tree.write("docs/specs/alpha/progress.md", "# Progress\n");
    tree.write("docs/specs/alpha/" + file, template);
    committed.start = template;
    const { phases: [phase] } = joinedSpecState(spec, path => path === file ? read() : undefined, { spec: specDoc(), phases: [phaseDoc({ id: "2", file })] });
    const entry = phaseBlock(phase!, true);
    expect(entry).toContain("isn't written yet");
    expect(entry).toContain("- [ ] 2.1");
    expect(entry).not.toContain("Stop until");
    committed["origin/main"] = "from main";
    expect(read()).toBe("from main");
    tree.write("docs/specs/alpha/" + file, "from this computer");
    expect(read()).toBe("from this computer");
    committed.start = "from the start";
    expect(read()).toBe("from the start");
  } finally { tree.cleanup(); }
});
