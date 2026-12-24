import { claimsOf } from "../claims/claim-store";
import { digest } from "../core/digest";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import { planSourceOf } from "../plan/read-plans";
import { seenPulls } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import { BOARD_LAYOUT, META_PATH } from "../record/layout";
import { recordLayout } from "../record/view";
import { NO_ORIGIN, type Upkeep } from "../sync/keep-current";
import { boardFacts } from "./wait-board";
import { isAwaited, reviewOf, type AwaitedPulls } from "./wait-pr";
import type { WatchScope } from "./wait-scope";
import { changeReason, type Facts } from "./wait-state";

// What the last tick saw of the things people share.
export interface Sampled {
  // When it had decided. A PR that was settled before that is read once more.
  at: number;
  board: Facts;
  claims: Facts;
  reviews: Facts;
  awaited: AwaitedPulls;
}

export interface SharedWatch {
  stamp(): string;
  change(): string | undefined;
  // Reads the remote when that is due. Throws while it can't be read.
  sync(): Promise<string | undefined>;
}

const ROUND_EVERY_MS = 15_000;

// The remote as the hub has it, compared with what the last tick saw there. A part that nobody has read yet is no change.
export function sharedWatch(opened: Result<Upkeep>, scope: WatchScope, sampled: Sampled, isOurs: (session: string) => boolean = () => false): SharedWatch {
  if (!opened.ok) return { stamp: () => "", change: () => undefined, async sync() { if (opened.reason !== NO_ORIGIN) throw Error(opened.reason); return undefined; } };
  const upkeep = opened.value;
  const { hub, project } = upkeep;
  const watched = [...sampled.reviews.keys()].map(Number).filter(Number.isSafeInteger);
  if (watched.length) bookkeeping.watchPulls(hub, project, watched, sampled.at);
  let read: { news: number; facts: Facts } | undefined;

  function board(): Facts {
    const news = upkeep.news();
    if (read?.news === news) return read.facts;
    const view = confirmedRecord(hub, project, (path) => path === META_PATH || concerns(path, scope));
    if (!view.ok) throw Error(view.reason);
    const layout = recordLayout(view.value);
    if (view.value.version(META_PATH) && (!layout || layout > BOARD_LAYOUT)) throw Error("unreadable board layout");
    read = { news, facts: boardFacts(planSourceOf({ kind: "read", view: view.value, live: true }), scope) };
    return read.facts;
  }

  function claims(): Facts {
    const rows = claimsOf(hub, project);
    if (!rows.ok) throw Error(rows.reason);
    return new Map(rows.value.filter(({ spec, session }) => scope.specs.has(spec) && !isOurs(session)).map(({ spec, phase, sha }) => [`${spec} ${phase} remote ownership`, sha ?? ""]));
  }

  function reviewed(): string | undefined {
    const pulls = seenPulls(hub, project);
    if (!pulls.ok) throw Error(pulls.reason);
    const changed = [...sampled.reviews].find(([number, version]) => {
      const seen = pulls.value.get(Number(number));
      return seen && seen !== "unread" && reviewOf(seen.pull) !== version;
    });
    if (changed) return `PR #${changed[0]} review changed`;
    // The tick can have GitHub's answer from before it was opened or held. Then nobody compares it from here on.
    const missed = [...pulls.value.values()].find((seen) => seen !== "unread" && !sampled.reviews.has(String(seen.pull.number)) && isAwaited(sampled.awaited, seen.pull));
    return missed && missed !== "unread" ? `PR #${missed.pull.number} waits for a review` : undefined;
  }

  function compare(): string | undefined {
    const seen = upkeep.freshness();
    if (!seen.ok) throw Error(seen.reason);
    return (seen.value.claims ? changeReason(sampled.claims, claims()) : undefined)
      ?? (seen.value.record ? changeReason(sampled.board, board()) : undefined)
      ?? reviewed();
  }

  return {
    // Moves with every event and every read of the remote, whoever made it.
    stamp: () => digest([upkeep.news(), upkeep.freshness()]),
    // `sync` says so when the hub can't be read.
    change() {
      try { return compare(); } catch { return undefined; }
    },
    async sync(): Promise<string | undefined> {
      await upkeep.current({ every: ROUND_EVERY_MS });
      const found = compare();
      if (found) return found;
      const seen = upkeep.freshness();
      if (seen.ok && seen.value.problem) throw Error(outage(seen.value.problem));
      if (seen.ok && seen.value.pullsProblem && watched.length) throw Error(outage({ text: seen.value.pullsProblem, since: seen.value.pulls }));
      return undefined;
    },
  };
}

function concerns(path: string, { specs, producers, boardRunner }: WatchScope): boolean {
  const [folder, name] = path.split("/");
  return folder === "specs" && !!name && (!!boardRunner || specs.has(name) || producers.has(name));
}

function outage({ text, since }: { text: string; since: number }): string {
  return `the remote could not be read since ${new Date(since).toTimeString().slice(0, 5)} (${text})`;
}
