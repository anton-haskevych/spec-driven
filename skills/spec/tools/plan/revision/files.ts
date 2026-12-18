import { relative, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readTextIfExists } from "../../core/files";
import { setFrontmatterLine, removeFrontmatterLine } from "../../core/frontmatter-patch";
import { phaseFileText } from "../../phases/template";
import type { FileChange } from "../../core/land-on-ref";
import { planExport } from "../export";
import { historyText, HISTORY } from "./history";
import type { Revision } from "./preview";

export function publicationFiles(root: string, revision: Pick<Revision, "inputs" | "after">): FileChange[] {
  const edits: FileChange[] = [];
  for (const { folder, source, plan } of revision.inputs) {
    const next = revision.after.get(folder.name)!;
    const path = (pointer: string) => relative(root, join(folder.dir, pointer));
    const read = (pointer: string) => readTextIfExists(join(folder.dir, pointer));
    const files = next.phases.filter(p => !p.retired).map(p => {
      if (!/^phases\/[\w.-]+(?:\/plan)?\.md$/.test(p.file)) throw Error("Invalid phase pointer " + p.file);
      const old = plan.phases.find(before => before.id === p.id);
      let text = read(p.file);
      if (!old) {
        if (text !== undefined) throw Error("Competing guidance: " + p.file);
        text = phaseFileText({ id: p.id, title: p.title, edges: p, onBoard: source === "board" });
        if (source === "board") edits.push({ path: path(p.file), text });
      }
      if (!text) throw Error("Missing guidance for " + p.file);
      return { pointer: p.file, text };
    });
    if (source === "board") continue;
    if (!isDeepStrictEqual(plan.questions ?? [], next.questions ?? [])) throw Error("File plan cannot represent board question history");
    const active = { ...next, phases: next.phases.filter(p => !p.retired) };
    const exported = planExport(active, { progress: read("progress.md") ?? "", phases: files }, false);
    for (const { pointer, text } of exported.files) {
      const phase = active.phases.find(p => p.file === pointer);
      const gate = phase?.gate;
      const updated = !phase ? { kind: "ok", text } as const : gate ? setFrontmatterLine(text, "gate", gate) : removeFrontmatterLine(text, "gate");
      if (updated.kind !== "ok") throw Error("Invalid phase guidance " + pointer);
      edits.push({ path: path(pointer), text: updated.text });
    }
    edits.push({ path: path(HISTORY), text: historyText(next) });
  }
  return edits;
}
