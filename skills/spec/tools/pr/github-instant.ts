import { isCalendarDay } from "../core/schedule";

export function githubInstant(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT[0-2]\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)
    && isCalendarDay(value.slice(0, 10)) && Number.isFinite(Date.parse(value)) && Number(value.slice(11, 13)) < 24 ? value : undefined;
}
