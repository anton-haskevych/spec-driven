import type { Git } from "../core/git";
import type { Hub } from "../hub/open";
import { documentsAt } from "../mainline/main-documents";
import { gitMergeEvidence } from "../plan/merge-proof";
import { recordSeenPrs } from "../plan/record-seen-prs";
import { publishedSettings } from "../playbook/settings";
import { toPrRows } from "../pr/checks/rollup";
import type { releaseGitHub } from "../pr/release-github";
import { storedLists } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import type { RecordPort } from "../record/ref";
import { changedPaths, stillPublished } from "./live-policy";
import { publishable } from "./publish-live";
import { settleLive } from "./settle-live";
import { storedMain } from "./tips";

export interface BoardSettlePorts {
  hub: Hub;
  project: string;
  now(): number;
  git: Git;
  record: RecordPort;
  // What GitHub says about merges into this branch.
  github(branch: string): ReturnType<typeof releaseGitHub>;
  // Tools from a source checkout release nothing.
  source: boolean;
  allowedStatuses(): string[];
}

interface Main { name: string; tip: string }

// Puts what GitHub decided about the board's PRs onto the board: first which work they merged, then what of it is released.
// The answer says why something still waits.
export async function settle(ports: BoardSettlePorts, at: number): Promise<string | undefined> {
  const { hub, project, git, record } = ports;
  const main = storedMain(hub, project), lists = storedLists(hub, project), board = confirmedRecord(hub, project);
  if (!main.ok || !main.value || !lists.ok || !board.ok) return "incomplete published board";
  await recordSeenPrs(git, record, board.value, toPrRows(lists.value.open, lists.value.recent), main.value.name);
  return settleReleases(ports, main.value, at);
}

async function settleReleases({ hub, project, now, git, record, github, source, allowedStatuses }: BoardSettlePorts, main: Main, at: number) {
  // Again, because the merges that were just recorded are on it.
  const view = confirmedRecord(hub, project);
  if (!view.ok) return view.reason;
  const docs = documentsAt(git, main.tip);
  if (!docs.ok) return docs.reason;
  const ancestor = (a: string, b: string) => git.run(["--no-replace-objects", "merge-base", "--is-ancestor", a, b]).code === 0;
  return settleLive({
    hub, project, record, at, now, source, view: view.value,
    evidence: gitMergeEvidence(git, main.name, true),
    policy: publishedSettings(docs.value), github: github(main.name),
    paths: sha => ancestor(sha, main.tip) ? changedPaths(git, sha) : undefined,
    contains: (sha, next) => ancestor(sha, next) && ancestor(next, main.tip),
    current: () => publishable(hub, project, allowedStatuses(), docs.value.specs()),
    published: () => stillPublished(git, main),
  });
}
