import type { Git } from "../core/git";
import type { Hub } from "../hub/open";
import { mainDocuments } from "../mainline/main-documents";
import { answersInHub } from "../plan/git-answer-store";
import { recordSeenPrs } from "../plan/record-seen-prs";
import { evidenceBySpec, type SpecEvidence } from "../plan/spec-evidence";
import type { Unwritten } from "../plan/write-specs";
import { publishedSettings } from "../playbook/settings";
import { toPrRows } from "../pr/checks/rollup";
import type { releaseGitHub } from "../pr/release-github";
import { storedLists } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import type { RecordPort } from "../record/ref";
import { stillPublished } from "./live-policy";
import { publishable } from "./publish-live";
import { failed, type SettleEnding } from "./settle-ending";
import { settleLive } from "./settle-live";
import { putOffSpecs } from "./stuck-specs";
import { HOURLY, SOON, refusals, type Stop } from "./stuck-specs-rules";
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

// After this it goes on with what is kept. Each answer is kept at once, so the next one begins there.
const ASKS_FOR_MS = 60_000;
const CAME_UP_LATE = "a question came up while the board was written", WAITS_FOR_COMMIT = "waiting for a commit that this clone lacks";

// Puts what GitHub decided about the board's PRs onto the board: first which work they merged, then what of it is released.
export async function settle(ports: BoardSettlePorts, at: number): Promise<SettleEnding> {
  const { hub, project, git, record } = ports;
  const main = storedMain(hub, project), lists = storedLists(hub, project), board = confirmedRecord(hub, project);
  if (!main.ok || !main.value || !lists.ok || !board.ok) return failed("incomplete published board");
  const putOff = putOffSpecs(hub, project, at);
  let isTimeUp = false;
  const evidence = evidenceBySpec(git, main.value, answersInHub(hub, project), (spec) => {
    const took = ports.now() - at;
    // Nobody knows how long it took when the clock went back.
    isTimeUp ||= !putOff.has(spec) && (took < 0 || took >= ASKS_FOR_MS);
    return !isTimeUp && !putOff.has(spec);
  });
  const unrecorded = await recordSeenPrs(record, board.value, toPrRows(lists.value.open, lists.value.recent), main.value.name, evidence);
  const released = await settleReleases(ports, main.value, at, evidence);
  const isAllRead = !evidence.withheld.size && ![...evidence.doubts.values()].some((whys) => whys.has("failed") || whys.has("not asked"));
  // What is kept needs no time, and those that are put off or hang have a time of their own.
  const isCut = isTimeUp && [...evidence.withheld].some((spec) => !putOff.has(spec) && !evidence.stops.has(spec));
  return { ...endingOf(unrecorded, released, evidence, isCut), withheld: evidence.withheld, ...(isAllRead && { unanswerable: evidence.unanswerable }) };
}

// What nobody could find out is no "no", so it is looked at again.
function endingOf(unrecorded: Unwritten, released: SettleEnding, { doubts, stops, withheld, hasLearned }: SpecEvidence, isCut: boolean): SettleEnding {
  const stuck = new Map<string, Stop>([...refusals(unrecorded.refused), ...released.stuck ?? [], ...stops]);
  const isOpen = (spec: string) => !stuck.has(spec) && !withheld.has(spec);
  const late = [...unrecorded.later].find(([spec]) => isOpen(spec))?.[1] ?? ([...doubts].some(([spec, whys]) => whys.has("not asked") && isOpen(spec)) ? CAME_UP_LATE : undefined);
  const why = unrecorded.why ?? late ?? [...stuck.values()][0]?.raw ?? (released.end === "failed" ? released.why : undefined);
  const times = [released.again];
  if (doubts.size) times.push(HOURLY);
  if (unrecorded.why !== undefined || late !== undefined) times.push(SOON);
  // Without a new answer and without a spec that is put off from now on, the next one would end at the same question.
  if (isCut) times.push(hasLearned() || stops.size ? 0 : SOON);
  const ending = { ...released, again: Math.min(...times), stuck };
  if (why !== undefined) return { ...ending, end: "failed", why };
  if (isCut) return { ...ending, end: "time was up" };
  return { ...ending, ...(doubts.size && released.end === "finished" && { end: "waits", why: WAITS_FOR_COMMIT }) };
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
      if (paths !== undefined && paths !== "unknown") return paths;
      return evidence.withheld.has(spec) ? "not asked" : undefined;
    },
    contains(sha, next, spec) {
      const answers = evidence.answers(spec);
      const isInRun = answers.isIn(sha, next);
      return isInRun === "yes" ? answers.isOnMain(next) : isInRun;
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
