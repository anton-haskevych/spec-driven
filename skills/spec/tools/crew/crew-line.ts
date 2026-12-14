// The line a crew worker's handoff ends with (handoff.md §4 → Crew worker):
// `Crew: needs you <n> (a question on the board, or its in-flight note) · say if wrong <n> · PR group ready <group | no> · next <…> · servers stopped <…>`
export interface CrewLine {
  raw: string;
  needsYou: number;
  sayIfWrong: number;
  prGroupReady?: string;
  next: string;
}

export function findCrewLine(text: string): CrewLine | undefined {
  const raw = text
    .split("\n")
    .map((line) => line.trim())
    .findLast((line) => line.startsWith("Crew:"));
  if (raw === undefined) return undefined;
  const group = field(raw, /PR group ready (\S+)/);
  return {
    raw,
    needsYou: Number(field(raw, /needs you (\d+)/) ?? 0),
    sayIfWrong: Number(field(raw, /say if wrong (\d+)/) ?? 0),
    ...(group && group !== "no" ? { prGroupReady: group } : {}),
    next: field(raw, /next ([^·]+)/)?.trim() ?? "nothing",
  };
}

function field(line: string, pattern: RegExp): string | undefined {
  return pattern.exec(line)?.[1];
}

// The display parser accepts older abbreviated reports. Closing a joined worker
// requires the complete terminal line from both the commit and the final answer.
export function completedFooter(text: string): string | undefined {
  const lines = text.trimEnd().split("\n");
  if (lines.at(-1) === "Handed off.") lines.pop();
  const line = lines.at(-1);
  if (!line || lines.filter(l => l.trimStart().startsWith("Crew:")).length !== 1) return;
  const pattern = /^Crew: needs you 0(?: \([^·\r\n]+\))? · say if wrong (0|[1-9]\d*) · PR group ready (?:no|[\w-]+) · next (?:nothing|phase [\w.-]+) · servers stopped \S[^·\r\n]*$/;
  const count = pattern.exec(line)?.[1];
  if (count && Number.isSafeInteger(Number(count))) return line;
}
