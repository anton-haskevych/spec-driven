import { existsSync, mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gitCommonDir, stateDirIn, type Git } from "../core/git";
import type { Seamed } from "../core/git-seams";
import type { TipRead } from "../core/land-on-ref";
import { BOARD_LAYOUT, META_PATH } from "./layout";
import { directRecordTip, fetchRecordTip, gitRecordPort, type RecordPort } from "./ref";
import { isLive, recordFromHub, type SharedRecord } from "./shared-record";
import { unsentHere } from "./changes-here";
import type { UnsentChange } from "./unsent";
import { readRecordSnapshot, recordLayout, type RecordView } from "./view";

export interface RecordReadPort extends Pick<RecordPort, "blobIdsByPath" | "readBlobs"> {
  fetchTip(shared?: string): TipRead;
  trackingTip(): string | undefined;
  lastFetched(): Date | undefined;
  markFetched(at: Date): void;
  // What the sessions of this computer share. Undefined: there is no hub to read.
  shared(): SharedRecord | undefined;
  // What this computer changed and the remote doesn't have.
  unsent(): readonly UnsentChange[];
}

// `origin`: ask it now, for what a release or a publication is decided by. `hub`: what the last round read, which the
// command brought up to date before (sync/bring-up-to-date.ts). `clone`: what this clone last fetched.
export type ReadFrom = "origin" | "hub" | "clone";

export type RecordRead =
  | { kind: "none"; problem?: string }
  // `live`: read in the last minute, so a start may go by it. `isCurrent`: the hub's, and the last look at the remote went
  // well. That is enough to show it and to save by it, whatever its age. `unsent`: what this computer changed and `view` doesn't have.
  | { kind: "read"; view: RecordView; live: boolean; isCurrent?: boolean; ageMs?: number; offline?: string; unsent?: readonly UnsentChange[] }
  | { kind: "newer"; layout: number };

export interface RecordReadOptions {
  from: ReadFrom;
  now: Date;
}

function originTip(port: RecordReadPort, shared?: string): TipRead {
  // Concurrent fetches can race on the tracking ref. An outage or an invalid reply must surface immediately.
  const attempts = 3;
  let tip = port.fetchTip(shared);
  for (let n = 1; tip.kind === "busy" && n < attempts; n++) tip = port.fetchTip(shared);
  return tip;
}

// One read per command. Only `origin` touches the network: hooks and the doctor, and every reader while the board is
// off, use what the last fetch left. So does a command without a hub, or before the first round.
export function readRecord(port: RecordReadPort, options: RecordReadOptions): RecordRead {
  const shared = options.from === "clone" ? undefined : port.shared();
  if (options.from === "hub" && shared?.view) return sharedRead(shared.view, shared, options.now.getTime());
  // Before the tip: a change that is sent in between shows twice for a moment, never as undone.
  const unsent = shared?.unsent ?? port.unsent();
  const known = shared?.view?.tip;
  const fetched = options.from === "origin" ? originTip(port, known?.kind === "at" ? known.sha : undefined) : undefined;
  if (fetched?.kind === "absent") return { kind: "none" };
  if (fetched?.kind === "at") {
    if (shared?.view && known?.kind === "at" && known.sha === fetched.sha) return readable(shared.view, { live: true, ageMs: 0, unsent });
    port.markFetched(options.now);
    return snapshot(port, fetched.sha, { live: true, ageMs: 0, unsent });
  }
  if (fetched && shared?.view?.tip.kind === "at")
    return readable(shared.view, { live: false, offline: fetched.reason, ageMs: Math.max(0, options.now.getTime() - shared.readAt), unsent });
  const tip = port.trackingTip();
  const reason = fetched && "reason" in fetched ? fetched.reason : shared?.problem;
  if (tip === undefined) return reason === undefined ? { kind: "none" } : { kind: "none", problem: reason };
  const last = port.lastFetched();
  const ageMs = last ? Math.max(0, options.now.getTime() - last.getTime()) : undefined;
  return snapshot(port, tip, { live: false, unsent, ...(ageMs === undefined ? {} : { ageMs }), ...(reason ? { offline: reason } : {}) });
}

export const isGoodToShow = (read: RecordRead): boolean => read.kind === "read" && (read.live || read.isCurrent === true);

export function recordViewOf(read: RecordRead): RecordView | undefined {
  return read.kind === "read" ? read.view : undefined;
}

type How = Omit<Extract<RecordRead, { kind: "read" }>, "kind" | "view">;

// A start goes by its age alone. GitHub can be down while the board is read every few seconds.
function sharedRead(view: RecordView, { readAt, problem, unsent }: SharedRecord, now: number): RecordRead {
  if (view.tip.kind === "absent") return { kind: "none" };
  const live = isLive(readAt, now);
  return readable(view, { live, isCurrent: problem === undefined, unsent, ageMs: Math.max(0, now - readAt), ...(!live && problem !== undefined && { offline: problem }) });
}

function snapshot(port: RecordReadPort, tip: string, how: How): RecordRead {
  const view = readRecordSnapshot(port, tip);
  return view.ok ? readable(view.value, how) : { kind: "none", problem: view.reason };
}

function readable(view: RecordView, how: How): RecordRead {
  const layout = recordLayout(view);
  if (layout === undefined && view.version(META_PATH) !== undefined) return { kind: "none", problem: "unreadable board layout" };
  if (layout !== undefined && layout > BOARD_LAYOUT) return { kind: "newer", layout };
  return { kind: "read", view, ...how };
}

// The common dir is asked for only once a record exists, so a repo without one pays no extra git call.
export function gitRecordReadPort(git: Git, { seams }: Seamed = {}): RecordReadPort | undefined {
  if (seams?.recordPorts) return seams.recordPorts(git)?.read;
  const port = gitRecordPort(git);
  return port ? recordReadPortOn(git, port) : undefined;
}

// The read side of a write port this clone already has: one origin lookup serves both.
export function recordReadPortOn(git: Git, port: RecordPort): RecordReadPort {
  let stamp: string | undefined;
  const stampPath = () => {
    if (stamp === undefined) {
      const commonDir = gitCommonDir(git);
      stamp = commonDir.ok ? stateDirIn(commonDir.value, "record-fetched") : "";
    }
    return stamp;
  };
  return {
    fetchTip: shared => fetchRecordTip(git, undefined, shared),
    shared: () => recordFromHub(git, port),
    unsent: () => unsentHere(git),
    blobIdsByPath: port.blobIdsByPath,
    readBlobs: port.readBlobs,
    trackingTip() {
      const tip = directRecordTip(git);
      return tip?.kind === "at" ? tip.sha : undefined;
    },
    lastFetched: () => {
      const path = stampPath();
      return path && existsSync(path) ? statSync(path).mtime : undefined;
    },
    markFetched(at) {
      const path = stampPath();
      if (!path) return;
      mkdirSync(dirname(path), { recursive: true });
      if (!existsSync(path)) writeFileSync(path, "");
      utimesSync(path, at, at);
    },
  };
}
