import { basename } from "node:path";
import { onDemand } from "../core/on-demand";
import type { PrCell, SessionCell } from "./model";

export const EMPTY = "—";
const UNKNOWN = "?";
const MINUTE_MS = 60_000;
// Takes 60 ms to make, and most commands print no age.
const duration = onDemand(() => new Intl.DurationFormat("en", { style: "narrow" }));

export function lane(title: string, lines: readonly string[]): string {
  return [title, ...(lines.length > 0 ? lines : ["none"]).map((line) => `  ${line}`)].join("\n");
}

export function rowName(row: { spec: string; phase?: string; prGroup?: string }): string {
  const name = row.phase === undefined ? row.spec : `${row.spec} · ${row.phase}`;
  return row.prGroup ? `${name} (PR ${row.prGroup})` : name;
}

export function monthDay(isoDay: string): string {
  return isoDay.slice(5, 10);
}

export function clock(date: Date): string {
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

export function stamp(date: Date): string {
  return `${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${clock(date)}`;
}

export function ago(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / MINUTE_MS));
  if (minutes >= 24 * 60) return duration().format({ days: Math.floor(minutes / (24 * 60)) });
  if (minutes >= 60) return duration().format({ hours: Math.floor(minutes / 60) });
  return minutes > 0 ? duration().format({ minutes }) : "<1m";
}

// For what is read every few seconds.
export function agoInSeconds(then: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000));
  if (seconds >= 60) return ago(then, now);
  return seconds > 0 ? duration().format({ seconds }) : "<1s";
}

export interface Checkouts {
  here: string;
  mainCheckout?: string;
}

const MAIN_CHECKOUT = "main checkout";
const HERE = " ◀ here";

export function workspaceName(workspace: string, checkouts: Checkouts): string {
  return workspace === checkouts.mainCheckout ? MAIN_CHECKOUT : basename(workspace);
}

export function workspaceCell(workspace: string | undefined, checkouts: Checkouts): string {
  if (!workspace) return EMPTY;
  return workspaceName(workspace, checkouts) + (workspace === checkouts.here ? HERE : "");
}

export function sessionCell(session: SessionCell | undefined, now: Date): string {
  if (!session) return EMPTY;
  return "since" in session ? `${session.status} ${ago(new Date(session.since), now)}` : session.status;
}

export function prCell(pr: PrCell | "unknown" | undefined): string {
  if (!pr) return EMPTY;
  if (pr === "unknown") return UNKNOWN;
  const number = `#${pr.number}${pr.draft ? " draft" : ""}`;
  if (!pr.listed) return `${number} ${UNKNOWN}`;
  if (pr.state) return `${number} ${pr.state}`;
  if (pr.babysitting) return `${number} babysitting`;
  if (pr.failing) return `${number} ✗ ${pr.failing}`;
  if (pr.pending) return `${number} … ${pr.pending}`;
  return pr.verdict === "green" ? `${number} ✓` : number;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}
