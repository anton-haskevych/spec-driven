// What an event can say. Each phase adds the kinds it writes. An older session skips a kind it doesn't know.
export const EVENT_KINDS = ["worker-started", "worker-ended", "question-asked", "question-answered", "crew-changed"] as const;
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
  toSession?: string;
}

export interface HubEvent extends NewEvent {
  seq: number;
  at: number;
}
