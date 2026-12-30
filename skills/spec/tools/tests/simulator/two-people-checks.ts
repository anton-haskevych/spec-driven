import { isDeepStrictEqual } from "node:util";
import { attemptsOf } from "../../claims/claim-attempts";
import { claimsOf } from "../../claims/claim-store";
import { eventsAfter } from "../../hub/events";
import { planning } from "../../plan/intents";
import { phaseDocPath } from "../../plan/kinds";
import type { RecordView } from "../../record/view";
import { withUnsent } from "../../record/with-unsent";
import { docOf } from "../fake-record";
import { valueOf } from "../hub-fixture";
import { leakedKeys } from "./folders";
import type { PersonsComputer } from "./persons-computer";
import type { Saved, TwoPeople } from "./two-people";

// What must hold for two people who share a board.

interface PhaseShown { tasks: { id: string; text: string; done: boolean }[] }

const newsOf = (world: TwoPeople, { hub }: PersonsComputer) => valueOf(eventsAfter(hub, { hub: hub.id, seq: world.newsBefore.get(hub)! })).events.filter(({ project }) => project === world.project);
export const notKept = (world: TwoPeople, computer: PersonsComputer) => newsOf(world, computer).filter(({ kind }) => kind === "change-dropped");

// After every step.
export function wrongNow(world: TwoPeople): string[] {
  const { origin, saved, computers, told, wrong } = world;
  const markers = origin.markers(), twice = markers.filter((marker, at) => markers.indexOf(marker) !== at);
  return [...wrong, ...told.problems(), ...leakedKeys(origin), ...computers.flatMap(({ folders }) => folders.wrong), ...saved.filter(({ marker }) => twice.includes(marker)).map((each) => `${nameOf(world, each)} landed twice`), ...computers.flatMap((computer) => wrongOn(world, computer))];
}

function wrongOn(world: TwoPeople, computer: PersonsComputer): string[] {
  const { origin, saved, project, now } = world, { confirmed, unsent } = world.hereOf(computer), lost = notKept(world, computer);
  const shown = confirmed.tip.kind === "at" ? withUnsent(confirmed, unsent, planning.planners, planning.validate) : undefined;
  const changes = saved.filter(({ by }) => by === computer).flatMap((each) => {
    const { marker, what } = each, name = nameOf(world, each), landed = origin.has(marker);
    if (!landed && !unsent.some((change) => change.marker === marker)) return lost.some(({ toSession, text }) => toSession === each.session && text.includes(aboutOf(each))) ? [] : [`${name} is gone and nobody was told`];
    return [...(shown ? notShown(shown, each).map((how) => `${name} ${how}`) : []), ...(landed && "commit" in what && !origin.commits.has(what.commit) ? [`${name} is on the board without its commit`] : [])];
  });
  const attempts = valueOf(attemptsOf(computer.hub, project, now())).map(({ claim: { sha } }) => sha);
  return [...changes, ...valueOf(claimsOf(computer.hub, project)).filter(({ sha }) => sha && attempts.includes(sha)).map(({ spec, phase }) => `${spec} ${phase} is taken here before anybody asked whether it may`)];
}

function notShown(shown: RecordView, { spec, phase, what }: Saved): string[] {
  const { tasks } = shown.doc(phaseDocPath(spec, phase)) as PhaseShown;
  if ("task" in what) return tasks.some(({ id, done }) => id === what.task && done) ? [] : ["looks undone"];
  const times = tasks.filter(({ text }) => text === what.text).length;
  return times === 1 ? [] : [`is shown ${times} times`];
}

// Once everything has come to rest: both computers have what origin has, and changes of one phase landed in their order.
export function wrongAtTheEnd(world: TwoPeople): string[] {
  const { origin, saved, computers, told } = world, markers = origin.markers();
  const landed = saved.filter(({ marker }) => markers.includes(marker));
  const overtook = landed.filter((each, at) => landed.slice(0, at).some((earlier) => earlier.by === each.by && earlier.spec === each.spec && earlier.phase === each.phase && markers.indexOf(earlier.marker) > markers.indexOf(each.marker)));
  return [...wrongNow(world), ...told.leftBehind(), ...told.lostInSilence(), ...overtook.map((each) => `${nameOf(world, each)} overtook an earlier one`), ...computers.flatMap((computer) => differentOn(world, computer))];
}

function differentOn(world: TwoPeople, computer: PersonsComputer): string[] {
  const { origin, saved, project, now } = world, { person, hub } = computer, { confirmed } = world.hereOf(computer);
  const rows = valueOf(claimsOf(hub, project)).map(({ spec, phase, session, sha }) => [spec, phase, session, sha].join(" ")).sort();
  const there = [...origin.claims.refs.values()].map(({ claim, sha }) => [claim.spec, claim.phase, claim.sessionId, sha].join(" ")).sort();
  const paths = [...new Set([...confirmed.paths(), ...origin.record.filesAt(origin.record.tip).keys()])];
  // Each is news when it is read, whoever made it. Who reads everything again hears of none.
  const news = newsOf(world, computer).filter(({ kind }) => kind === "board-changed").length, most = saved.filter(({ marker }) => origin.has(marker)).length + origin.releases;
  return [
    ...(isDeepStrictEqual(rows, there) ? [] : [`${person} sees the claims [${rows}], and origin has [${there}]`]),
    ...paths.filter((path) => !isDeepStrictEqual(confirmed.doc(path), docOf(origin.record, path))).map((path) => `${person} doesn't see ${path} as it is`),
    ...(news > most ? [`${person} heard of a change twice`] : []),
    ...valueOf(attemptsOf(hub, project, now())).map(({ claim: { claim } }) => `nobody ever finds out about the claim of ${claim.sessionId}`),
  ];
}

const aboutOf = ({ spec, phase, what }: Saved) => "task" in what ? `tick on ${spec} ${what.task} ` : `task on ${spec} phase ${phase} `;
const nameOf = ({ saved }: TwoPeople, each: Saved) => `change ${saved.indexOf(each) + 1} of ${each.session} (${aboutOf(each).trim()})`;
