import type { Git } from "../core/git";
import type { Hub } from "../hub/open";
import { mainDocuments } from "../mainline/main-documents";
import { answersInHub } from "../plan/git-answer-store";
import { recordSeenPrs } from "../plan/record-seen-prs";
import { evidenceBySpec, type SpecEvidence } from "../plan/spec-evidence";
import type { Doubt } from "../plan/stored-answers";
import type { Unwritten } from "../plan/write-specs";
import { publishedSettings } from "../playbook/settings";
import { toPrRows } from "../pr/checks/rollup";
import type { releaseGitHub } from "../pr/release-github";
import { storedLists } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import type { RecordPort } from "../record/ref";
import { stillPublished } from "./live-policy";
import { publishable } from "./publish-live";
import { failed, HOURLY, type SettleEnding } from "./settle-ending";
import { settleLive } from "./settle-live";
import { storedMain, storedMainTip } from "./tips";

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

const WHY_UNSURE = "Git gave no answer", WAITS_FOR_COMMIT = "waiting for a commit that this clone lacks";

// Puts what GitHub decided about the board's PRs onto the board: first which work they merged, then what of it is released.
export async function settle(ports: BoardSettlePorts, at: number): Promise<SettleEnding> {
  const { hub, project, git, record } = ports;
  const main = storedMain(hub, project), lists = storedLists(hub, project), board = confirmedRecord(hub, project);
  if (!main.ok || !main.value || !lists.ok || !board.ok) return failed("incomplete published board");
  const evidence = evidenceBySpec(git, main.value, answersInHub(hub, project));
  const unrecorded = await recordSeenPrs(record, board.value, toPrRows(lists.value.open, lists.value.recent), main.value.name, evidence);
  const released = await settleReleases(ports, main.value, at, evidence);
  const isAllRead = ![...evidence.doubts.values()].some(isUnread);
  return { ...endingOf(unrecorded, released, evidence.doubts), ...(isAllRead && { unanswerable: evidence.unanswerable }) };
}

const isUnread = (whys: ReadonlySet<Doubt>) => whys.has("failed") || whys.has("not asked");

// What nobody could find out is no "no", so it is a failure and is looked at again.
function endingOf(unrecorded: Unwritten, released: SettleEnding, doubts: SpecEvidence["doubts"]): SettleEnding {
  const unread = [...doubts].flatMap(([spec, whys]): [string, string][] => isUnread(whys) ? [[spec, WHY_UNSURE]] : []);
  const unsure = { ...Object.fromEntries([...unread, ...unrecorded.specs]), ...released.unsure };
  const again = doubts.size ? Math.min(released.again, HOURLY) : released.again;
  const why = unrecorded.why ?? [...unrecorded.specs.values()][0] ?? (released.end === "failed" ? released.why : Object.values(unsure)[0]);
  if (why !== undefined) return { ...released, ...failed(why, again), ...(Object.keys(unsure).length && { unsure }) };
  return { ...released, again, ...(doubts.size && released.end === "finished" && { end: "waits", why: WAITS_FOR_COMMIT }) };
}

async function settleReleases({ hub, project, now, git, record, github, source, allowedStatuses }: BoardSettlePorts, main: Main, at: number, evidence: SpecEvidence): Promise<SettleEnding> {
  // Again, because the merges that were just recorded are on it.
  const view = confirmedRecord(hub, project);
  if (!view.ok) return failed(view.reason);
  const docs = mainDocuments(git, hub, project, main.tip);
  if (!docs.ok) return failed(docs.reason);
  const passedOver = new Set<string>();
  const ending = await settleLive({
    hub, project, record, at, now, source, view: view.value,
    policy: publishedSettings(docs.value), github: github(main.name),
    paths(sha, spec) {
      const answers = evidence.answers(spec), paths = answers.isOnMain(sha) === "yes" ? answers.changedPaths(sha) : undefined;
      return paths === "unknown" ? undefined : paths;
    },
    contains(sha, next, spec) {
      const answers = evidence.answers(spec);
      return answers.isIn(sha, next) === "yes" && answers.isOnMain(next) === "yes";
    },
    current() {
      const publication = publishable(hub, project, allowedStatuses(), docs.value.specs());
      for (const spec of publication?.blocked ?? []) passedOver.add(spec);
      return publication;
    },
    main: { tip: main.tip, heard: () => storedMainTip(hub, project), isPublished: () => stillPublished(git, main) },
  });
  return { ...ending, passedOver };
}
