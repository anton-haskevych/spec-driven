import { fullCommit } from "./commit";
import type { Git } from "./git";
import type { Tip, TipRead } from "./land-on-ref";

const REF_LOCKED = /cannot lock ref|unable to create '[^']*\.lock'|unable to update local ref/i;

export const UNSAFE_TRACKING = { kind: "failed", reason: "cannot verify the direct tracking ref" } as const;

// Undefined when the ref is symbolic or unreadable: a write through it could move another ref.
export function directTip(git: Git, ref: string): Tip | undefined {
  // for-each-ref alone omits dangling symbolic refs.
  const symbolic = git.run(["symbolic-ref", "-q", "--no-recurse", ref]);
  if (symbolic.code !== 1 || symbolic.stdout || symbolic.stderr) return;
  const listed = git.run(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", ref]);
  if (listed.code || listed.stderr) return;
  if (!listed.stdout) return { kind: "absent" };
  const [, sha] = listed.stdout.split("\t");
  if (sha && fullCommit(sha) && !/^0+$/.test(sha) && listed.stdout === ref + "\t" + sha + "\t\n") return { kind: "at", sha };
}

// `before` is from before the network call: whoever moved the ref since then knows more.
export function moveTracking(git: Git, ref: string, before: Tip, after: Tip): TipRead {
  const current = directTip(git, ref);
  if (!current) return UNSAFE_TRACKING;
  const old = before.kind === "at" ? before.sha : "";
  if ((current.kind === "at" ? current.sha : "") !== old) return { kind: "busy", reason: "tracking ref changed" };
  if (after.kind === "absent" && !old) return after;
  const change = after.kind === "at" ? [ref, after.sha, old] : ["-d", ref, old];
  const result = git.run(["update-ref", "--no-deref", ...change]);
  if (!result.code) return after;
  return { kind: REF_LOCKED.test(result.stderr) ? "busy" : "failed", reason: result.stderr.trim() || UNSAFE_TRACKING.reason };
}
