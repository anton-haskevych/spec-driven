import { isoTimestamp } from "../core/schedule";
import { change } from "../hub/change";
import { coverPublishedSpec } from "../plan/published-coverage";
import type { RecordPort } from "../record/ref";
import type { PublishedSpecs } from "../cards/delivery";
import { bringCommit } from "../core/bring-commit";
import type { Git } from "../core/git";
import type { CommittedDocs } from "../core/spec-docs";
import { SPEC_NAME } from "../core/spec-folders";
import { withoutUndefined } from "../core/read-fields";
import { PUBLISHED_OBJECTS } from "../mainline/committed-files";
import { documentsAt } from "../mainline/main-documents";
import type { Upkeep } from "./keep-current";
import { storedMain, storedMainTip } from "./tips";

// A card can be published before its prep folder. Absence alone cannot prove deletion.
export function publishedSpecs(git: Git, { hub, project }: Pick<Upkeep, "hub" | "project">): PublishedSpecs {
  let docs: CommittedDocs | undefined;
  return name => {
    const main = storedMain(hub, project);
    if (!main.ok || !main.value) return;
    const { tip } = main.value;
    if (docs?.commit !== tip) {
      if (!bringCommit(git, tip)) return;
      const result = documentsAt(git, tip);
      if (!result.ok) return;
      docs = result.value;
    }
    const matches = docs.named(name);
    if (!matches.length) return deleted(git, tip, name) ? "deleted" : undefined;
    const [file] = matches;
    const claude = file?.read("CLAUDE.md");
    if (!file || matches.length !== 1 || claude === undefined) return;
    return withoutUndefined({ claude, brief: file.read("product-brief.md") });
  };
}

// A simultaneous file reopen may have checked the record while the old card was still open.
export function recheckPublished(git: Git, { hub, project }: Pick<Upkeep, "hub" | "project">, record: RecordPort, now: () => number) {
  return async (specs: readonly string[]) => {
    const main = storedMain(hub, project);
    if (!main.ok || !main.value) return;
    for (const spec of specs) {
      const text = await coverPublishedSpec(git, main.value.name, record, spec, isoTimestamp(new Date(now())), () => storedMainTip(hub, project));
      if (text) change(hub, () => ({ ok: true, value: undefined, events: [{ project, spec, kind: "card-replaced", text }] }));
    }
  };
}

function deleted(git: Git, tip: string, name: string): boolean {
  if (!SPEC_NAME.test(name)) return false;
  const path = `docs/specs/${name}/CLAUDE.md`;
  const log = git.out(["log", "-1", "--format=%H", "--no-renames", "--diff-filter=D", tip, "--", `:(top,literal)${path}`, `:(top,glob)*/${path}`], PUBLISHED_OBJECTS);
  return log.ok && !!log.value;
}
