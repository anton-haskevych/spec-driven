// Why nobody removes a folder, and in words.

export type Stays =
  | { why: "only-copies"; names: string[] }
  | { why: "in-use"; names: string[] }
  | { why: "unread"; names: [reason: string] };

const MOST_NAMES = 3;

export function staysBecause({ why, names }: Stays): string {
  const more = names.length - MOST_NAMES, some = [...names.slice(0, MOST_NAMES), ...more > 0 ? [`${more} more`] : []].join(", ");
  switch (why) {
    case "only-copies": return `it holds what is nowhere else: ${some}`;
    case "in-use": return `a program still runs there: ${some}`;
    case "unread": return `nobody can tell what is in it: ${some}`;
  }
}
