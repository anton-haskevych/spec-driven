import type { Result } from "../core/result";
import type { Liveness } from "../runtime/liveness";
import type { Claim } from "./store";

export interface Entering extends Pick<Claim, "spec" | "phase"> {
  session: string;
  // How its host lists it.
  name?: string;
  // The turn its first message started. Only an assigned Codex worker knows it.
  turn?: string;
  cwd: string;
  branch?: string;
}

// A tab that is about to open for a phase.
export interface OpeningTab {
  // It has its folder. With a session, whoever opens there has to use that id.
  placedIn(cwd: string, branch: string | undefined): Promise<Result<{ session?: string }>>;
  // It never opened. What to add when its place could not be given back.
  giveUp(why: string): Promise<string | undefined>;
}

export interface TabPlaces {
  open(spec: string, phase: string): Promise<Result<OpeningTab>>;
}

// The place a session has on this computer while it works on a phase. The claim says who has the phase, on every computer.
export interface PhasePlaces {
  // Whether the sessions behind these claims still run, by session.
  judge(claims: readonly Claim[]): Promise<ReadonlyMap<string, Liveness>>;
  // Before the claim is taken. Somebody made sure that it may be.
  enter(who: Entering): Promise<Result<void>>;
  claimed(who: Entering, claim: { record: Claim; sha?: string }): Result<void>;
  // It gave its phases back or never got the claim. False: its place is still held.
  leave(session: string, spec: string, phases: readonly string[]): Promise<boolean>;
  // It gives its phase back so that somebody else goes on with it at once.
  passOn?(who: Entering): boolean;
}
