export const RECORD_REF = "refs/spec-board/record";
export const RECORD_TRACKING_REF = "refs/spec-board-remote/record";
// The board's own, in meta.json. A version that reads fewer neither reads nor writes the board. Spec writer floors are independent.
export const BOARD_LAYOUT = 7;
export const OLDER_PLUGIN = "record: this plugin is older than the board's layout; update it";
// A spec below this one still keeps something in its files.
export const RECORD_LAYOUT = 4;
// The layout each step of data reached the record at: a spec below it still keeps that data in its files.
export const FIELDS_LAYOUT = 2;
export const NOTES_LAYOUT = 3;
export const CARDS_LAYOUT = 4;
// A plugin that can't read merge waits refuses that spec alone.
export const MERGE_WAIT_LAYOUT = 5;
// A sealed release. A plugin that doesn't know the hold refuses that spec.
export const RELEASE_LAYOUT = 6;

// A queued evidence tick can no longer close a task converted to code.
export const WORK_PROOF_LAYOUT = 7;

// Older writers can close a merged spec or give one gate credit for several PRs.
export const LIVE_LAYOUT = 8;

export function supportsSpecLayout(layout: number): boolean {
  return layout <= LIVE_LAYOUT;
}

// Every home the record has for a spec's data is in use, so nothing is read from its files.
export function currentSpecLayout(layout: number): boolean {
  return layout >= RECORD_LAYOUT && supportsSpecLayout(layout);
}

export const META_PATH = "meta.json";
