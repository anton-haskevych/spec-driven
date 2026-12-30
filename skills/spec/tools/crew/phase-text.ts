import { committedText, gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { docsOf } from "../core/spec-docs";
import { resolveSpec, type SpecFolder } from "../core/spec-folders";
import { isUntouched } from "../phases/template";

export const NOT_WRITTEN_YET = "The guidance for this phase isn't written yet. Work from the tasks and the spec's documents, and ask when they leave a choice open that changes what ships.";

interface Asked {
  // Where the overseer sits, and where a new phase's file is written first.
  root: string;
  runner: Runner;
  file: string;
  // Commits that can have it, the worker's own start first.
  from: readonly (string | undefined)[];
}

// The text of a phase for somebody who gets nothing else. A file that nobody wrote in yet says nothing, so the next one is
// asked.
export function phaseText(folder: SpecFolder, { root, runner, file, from }: Asked): string {
  const [start, ...others] = from.map((commit) => () => {
    const text = commit === undefined ? undefined : committedText(gitAt(folder.dir, runner), commit, file);
    return text?.ok ? text.value : undefined;
  });
  const here = resolveSpec(root, folder.name);
  const onThisComputer = () => typeof here === "string" ? undefined : docsOf(here).read(file);
  for (const read of [start, onThisComputer, ...others]) {
    const text = read?.();
    if (text && !isUntouched(text)) return text;
  }
  return NOT_WRITTEN_YET + "\n";
}
