// What an event can say. Each phase adds the kinds it writes. An older session skips a kind it doesn't know.
export const EVENT_KINDS = [
  "worker-started", "worker-ended", "question-asked", "question-answered", "crew-changed",
  // One per commit of the record. A commit that only says which session wrote last is "session-seen".
  "board-changed", "session-seen", "board-loaded", "plan-moved", "backlog-imported", "upkeep-result",
  // A change this computer saved. When it is on the remote, "board-changed" says so like for everybody else's.
  "change-saved", "card-replaced",
  // One that no longer fitted when it was sent.
  "change-dropped",
  // To one session: what a change replaced that its author had not seen, or what of it was left out.
  "change-replaced",
  // What a session hears about its own unsaved work.
  "saved-edits",
  // To one session: a release came before its claim, so the claim was taken back.
  "claim-lost",
  "claim-taken", "claim-released", "main-moved", "branch-moved", "pr-changed", "main-folder-moved", "main-folder-held",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface NewEvent {
  project: string;
  kind: EventKind;
  // For people, never parsed.
  text: string;
  spec?: string;
  phase?: string;
  person?: string;
  bySession?: string;
  machine?: string;
  toSession?: string;
}

export interface HubEvent extends NewEvent {
  seq: number;
  at: number;
}
