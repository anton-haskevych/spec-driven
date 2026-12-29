import { CLAIM_REFS } from "./remote-payload";
import { gitAt, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { validClaimSha } from "./remote-documents";
import type { RemoteClaimReadDeps, RemoteClaimListing, RemoteClaimReadRequest } from "./remote-read";

export function readOriginClaims(runner: Runner): RemoteClaimReadDeps["read"] {
  return async (request) => originClaimListing(gitAt(request.projectDir, runner), request);
}

// Once origin advertises a claim, a missing or unreadable commit must not permit an offline take.
export function originClaimListing(
  git: Git, { remote, refs }: Pick<RemoteClaimReadRequest, "remote" | "refs">,
): Result<RemoteClaimListing> & { offline?: true } {
  const listed = git.out(["ls-remote", "--refs", remote, `${refs}/*`], NETWORK);
  if (!listed.ok) return { ...listed, offline: true };
  const tips: ClaimTip[] = [];
  for (const row of listed.value ? listed.value.split("\n") : []) {
    const [sha, ref, extra] = row.split("\t");
    if (!sha || !validClaimSha(sha) || !ref?.startsWith(`${refs}/`) || extra !== undefined)
      return { ok: false, reason: "invalid origin claim advertisement" };
    tips.push({ ref, sha });
  }
  const listing = tips.length ? readMessages(git, tips) : { ok: true as const, value: "" };
  return listing.ok ? { ok: true, value: { remote, listing: listing.value } } : listing;
}

export interface ClaimTip { ref: string; sha: string }

function readMessages(git: Git, tips: ClaimTip[]): Result<string> {
  const stdin = tips.map(({ sha }) => sha + "\n").join("");
  const fetched = git.out(["fetch", "-q", "--stdin", "--refmap=", "--no-write-fetch-head", "--no-prune",
    "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin"], { ...NETWORK, stdin });
  return fetched.ok ? claimMessages(git, tips) : fetched;
}

// The text of each commit in such a listing.
export function claimBodies(listing: string): Map<string, string> {
  const fields = listing.split("\0");
  return new Map(fields.flatMap((sha, index): [string, string][] => (index % 3 === 1 ? [[sha, fields[index + 1] ?? ""]] : [])));
}

// Of commits that are already here.
export function claimMessages(git: Git, tips: readonly ClaimTip[]): Result<string> {
  const stdin = tips.map(({ sha }) => sha + "\n").join("");
  const read = git.run(["--no-replace-objects", "cat-file", "--batch"], { stdin });
  if (read.code !== 0) return { ok: false, reason: `cannot read origin claim commits: ${read.stderr.trim()}` };
  // Git frames each object as "<sha> <type> <bytes>\n<contents>\n".
  const bytes = Buffer.from(read.stdout);
  const rows: string[] = [];
  let start = 0;
  for (const { ref, sha } of tips) {
    const header = bytes.indexOf(0x0a, start);
    const [id, type, size, extra] = bytes.subarray(start, header).toString().split(" ");
    const end = header + 1 + Number(size);
    if (header < 0 || id !== sha || type !== "commit" || extra !== undefined || !size || !/^[1-9][0-9]*$/.test(size)
      || !Number.isSafeInteger(end) || end >= bytes.length || bytes[end] !== 0x0a)
      return { ok: false, reason: `missing or invalid origin claim commit ${sha}` };
    const commit = bytes.subarray(header + 1, end).toString();
    const separator = commit.indexOf("\n\n");
    if (separator < 0 || commit.includes("\0")) return { ok: false, reason: `malformed origin claim commit ${sha}` };
    rows.push(`${ref}\0${sha}\0${commit.slice(separator + 2)}\0`);
    start = end + 1;
  }
  if (start !== bytes.length) return { ok: false, reason: "unexpected trailing origin claim data" };
  return { ok: true, value: rows.join("") };
}

// Undefined: there is no origin to ask.
export function claimsIfConnected(git: Git): Result<RemoteClaimListing> | undefined {
  const remotes = git.out(["remote"]);
  if (!remotes.ok) return remotes;
  return remotes.value.split("\n").includes("origin") ? originClaimListing(git, { remote: "origin", refs: CLAIM_REFS }) : undefined;
}
