import type { Source } from "./wait-loop";

export interface Observation {
  sources: Partial<Record<Source, boolean>>;
  pass?: "busy" | "unavailable" | "verified" | "uncertain" | "prerequisite" | "capacity" | "decision";
  started?: number;
  reconciled?: number;
}

export function monitorHealth() {
  const confirmed = new Map<Source, number>();
  const failed = new Set<Source>();
  let outcome: Observation["pass"];
  let interrupted = false;
  function record(sample: Observation | undefined, now: number) {
    interrupted = !sample;
    if (!sample) return;
    for (const name of ["worker", "local", "remote", "reviews"] as const) {
      if (sample.sources[name] === true) {
        confirmed.set(name, now);
        failed.delete(name);
      } else if (sample.sources[name] === false) failed.add(name);
    }
    if (sample.pass) outcome = sample.pass;
  }
  function line(now: number, local: number, remote: number, busy: boolean) {
    const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000)) + "s";
    const state = interrupted ? "check interrupted" : outcome === "uncertain" ? "start unconfirmed" :
      outcome && outcome !== "verified" ? "last scheduling pass " + outcome : undefined;
    const samples = [...confirmed].map(([name, at]) => name + " " + seconds(now - at) + " ago");
    return [state, failed.size ? "unavailable " + [...failed].join(", ") : undefined,
      samples.length ? "last verified " + samples.join(", ") : "no verified sample yet",
      busy ? "checking now" : undefined, "next check in " + seconds(local - now) + " local, " + seconds(remote - now) + " remote"]
      .filter(Boolean).join(" · ");
  }
  return { record, line };
}
