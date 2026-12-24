import type { Result } from "../core/result";
import type { LiveSession } from "../sessions/live";
import { mayMissSessions } from "../sessions/own";

// Who is open on this computer, in both apps, for whoever gives a folder away or removes it. Without an answer from Codex a
// Codex session can't tell. A Claude session goes by what it sees, as on a computer without Codex.
export function openInBoth(claude: Result<LiveSession[]>, codex: Result<LiveSession[]> | undefined, own: string | undefined): Result<LiveSession[]> {
  if (!claude.ok || !codex) return claude;
  if (codex.ok) return { ok: true, value: [...claude.value, ...codex.value] };
  return mayMissSessions(own) ? codex : claude;
}
