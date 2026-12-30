import type { Holder } from "./holder";

const revisionHolder = { user: "spec-driven", host: "revision.invalid" };
const revisionWorkspace = "spec-driven:published-revision";

// This claim exists only in the same atomic push as the result. Anyone who sees it can
// replace it with an exact lease, even when its author never got the answer.
export function publishedRevision(id: string, folder: string, who: Holder) {
  return who.user === revisionHolder.user && who.host === revisionHolder.host && folder === revisionWorkspace &&
    /^revision-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
}
