import { isFinished, loadNodes } from "../graph/nodes";
import type { IdeaText } from "./idea-intent";
import { loadBacklog } from "./items";

export function ideaCandidates(root: string): IdeaText[] {
  const files = loadBacklog(root).map(item => ({ title: item.title, quote: item.body }));
  for (const node of loadNodes(root).values()) {
    if (!isFinished(node)) files.push({ title: node.title ?? node.spec.name, quote: "" });
  }
  return files;
}
