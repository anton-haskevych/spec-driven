import { join } from "node:path";
import type { InFlightNote } from "../core/in-flight";

// Never clip() a note: "Pick up from here" is its last section, the part the next session needs most.
const INLINE_LIMIT = 8000;

export function inFlightBlock(specDir: string, own: readonly InFlightNote[], others: readonly InFlightNote[] = []): string {
  const { whole, tooLarge } = fitWhole(own.filter(hasText));
  const elsewhere = others.filter(hasText);
  const status = tooLarge.length ? (whole.length ? "Partial" : "Linked") : "Complete";
  const paths = (notes: readonly InFlightNote[]) => notes.map((note) => `- ${recovery(specDir, note)}`);
  return [
    `### In-flight (raw) — ${status}`,
    whole.map((note) => `#### ${note.file}\n${note.text.trim()}`).join("\n\n") || (tooLarge.length ? "" : "(none)"),
    ...(tooLarge.length ? ["\nToo large to show here. Read each in full before acting:", ...paths(tooLarge)] : []),
    ...(elsewhere.length ? ["\nOther phases' pending notes, not this chunk's. Read one only when the work touches that phase:", ...paths(elsewhere)] : []),
  ].filter(Boolean).join("\n");
}

function recovery(specDir: string, { file, record }: InFlightNote): string {
  if (!record) return join(specDir, file);
  const parts = [
    record.base === "file" && join(specDir, file),
    record.base === "record" && "handoff",
    record.parks && "parks",
    record.questions && "questions and answers",
  ].filter(Boolean);
  return `Missing effective content for ${record.path} ${parts.join(" + ")} including queued edits. Stop until recovered.`;
}

function fitWhole(notes: readonly InFlightNote[]): { whole: InFlightNote[]; tooLarge: InFlightNote[] } {
  const whole: InFlightNote[] = [];
  const tooLarge: InFlightNote[] = [];
  let used = 0;
  for (const note of notes) {
    const size = note.text.trim().length;
    if (used + size > INLINE_LIMIT) {
      tooLarge.push(note);
      continue;
    }
    whole.push(note);
    used += size;
  }
  return { whole, tooLarge };
}

function hasText(note: InFlightNote): boolean {
  return note.text.trim() !== "";
}
