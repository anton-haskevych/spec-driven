import { authorName, type Git } from "../core/git";
import { UNKNOWN } from "../core/people";
import type { Holder } from "./holder";

// Who holds what is claimed from here.
export function readHolder(git: Git, host: string): Holder {
  return { user: authorName(git) ?? UNKNOWN, host };
}
