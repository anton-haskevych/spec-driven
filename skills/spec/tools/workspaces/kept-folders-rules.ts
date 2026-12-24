import { staysBecause, type Stays } from "./stays";

// When a person hears that a finished folder stays. Once, and again when something else holds it.

export interface KeptFolder {
  path: string;
  branch?: string;
  stays: Stays;
  since: number;
  lookedAt: number;
  toldAt?: number;
}

const DAY_MS = 24 * 60 * 60_000;
const MOST_FOLDERS = 5;

const isPassing = ({ why }: Stays) => why !== "only-copies";

export function keptNow(was: KeptFolder | undefined, { path, branch, stays }: Pick<KeptFolder, "path" | "branch" | "stays">, now: number): KeptFolder {
  // A path is used again for another branch.
  const before = was?.branch === branch ? was : undefined;
  const isSame = before !== undefined && isPassing(before.stays) === isPassing(stays);
  const isKnown = isSame && (isPassing(stays) || stays.names.every((name) => before.stays.names.includes(name)));
  return { path, ...(branch !== undefined && { branch }), stays, since: isSame ? before.since : now, lookedAt: now, ...(isKnown && before.toldAt !== undefined && { toldAt: before.toldAt }) };
}

// A program ends and a slow computer gets fast again, mostly before anybody needs to hear of it.
export const isDue = ({ toldAt, stays, since }: KeptFolder, now: number): boolean => toldAt === undefined && (!isPassing(stays) || now - since >= DAY_MS);

// What was found counts for a day. Whoever empties a folder waits that long at most.
export const isFresh = ({ stays, lookedAt }: KeptFolder, now: number): boolean => !isPassing(stays) && now - lookedAt < DAY_MS;

export function keptNews(folders: readonly KeptFolder[]): string[] {
  const [first] = folders, ask = "Tell the user, and delete nothing of it unless they say so.";
  if (!first) return [];
  if (folders.length === 1) return [`The finished folder ${first.path} stays: ${staysBecause(first.stays)}. ${ask}`];
  const more = folders.length - MOST_FOLDERS;
  const some = folders.slice(0, MOST_FOLDERS).map(({ path, stays }) => `${path} (${staysBecause(stays)})`);
  return [`${folders.length} finished folders stay: ${[...some, ...more > 0 ? [`${more} more, which trees prune lists`] : []].join(", ")}. ${ask}`];
}
