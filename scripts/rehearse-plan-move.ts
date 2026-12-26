import { fullCommit } from "../skills/spec/tools/core/commit";
import { gitAt } from "../skills/spec/tools/core/git";
import { systemRunner } from "../skills/spec/tools/core/run";
import { committedDocs } from "../skills/spec/tools/core/spec-docs";
import { filesAt } from "../skills/spec/tools/mainline/committed-files";
import { upkeepBatch } from "../skills/spec/tools/plan/upkeep-batch";
import { upkeepChoices } from "../skills/spec/tools/plan/upkeep-choices";
import { publishedSettings } from "../skills/spec/tools/playbook/settings";
import { BOARD_LAYOUT, META_PATH } from "../skills/spec/tools/record/layout";
import { gitRecordPort } from "../skills/spec/tools/record/ref";
import { readRecordSnapshot, recordLayout } from "../skills/spec/tools/record/view";

export function rehearse(root: string, main: string, record: string, now: Date) {
  if (!fullCommit(main) || !fullCommit(record) || !Number.isFinite(now.getTime()))
    throw Error("Expected two full local commit IDs and an ISO timestamp");
  const git = gitAt(root, {
    run(argv, options) {
      return systemRunner.run(argv, { ...options, env: { ...options?.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" } });
    },
  });
  const port = gitRecordPort(git);
  const files = filesAt(git, main);
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!port || !files.ok || !prefix.ok) throw Error("Cannot read the local project and its main snapshot");
  const docs = committedDocs(main, files.value, prefix.value);
  const { settings, problems } = publishedSettings(docs);
  if (problems.length || !settings.board.record || settings.docs !== "main") throw Error("Upkeep disabled at this main commit");
  const read = readRecordSnapshot(port, record);
  if (!read.ok) throw Error("Cannot read the local record snapshot");
  const view = read.value;
  if (view.version(META_PATH) && (recordLayout(view) ?? Infinity) > BOARD_LAYOUT) throw Error("Unsupported record layout");
  const choices = upkeepChoices(docs, view, new Map(), now);
  const batch = upkeepBatch(view, choices.joins);
  return {
    move: batch.joined, operations: batch.ops.length,
    stay: [...choices.stayed, ...batch.stayed].map(({ spec, reason }) => ({ spec, reason: reason.split("“")[0]!.trim() })),
    pending: choices.pending, checkBanner: choices.banners.map(plan => plan.spec.name),
  };
}

if (import.meta.main) {
  const [root, main, record, at] = Bun.argv.slice(2);
  if (!root || !main || !record || !at) throw Error("Expected project folder, main commit, record commit and ISO timestamp");
  console.log(JSON.stringify(rehearse(root, main, record, new Date(at)), null, 2));
}
