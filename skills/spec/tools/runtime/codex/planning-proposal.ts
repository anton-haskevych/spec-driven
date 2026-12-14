import type { Draft } from "./planning-entry-local";

// Review reconstructs this exact question from the committed blobs.
export function creationProposal(draft: readonly Draft[]) {
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify(draft), "hex");
  return ["Local plan " + digest, ...draft.map(({ path, text }) => "## " + path + "\n\n" + text)].join("\n\n");
}
