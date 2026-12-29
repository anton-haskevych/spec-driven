# Codex hook entry points

On main at 92421bfe the Codex importer assertion failed alone for hooks/codex.ts and hooks/old-chat.ts.
These are registered entry paths. hooks/codex.ts:7–8 measures the log and identifies a prompt.
hooks/old-chat.ts:10 checks a known overseer through codexAtWork.
Pin source and destination for all ten imports so a second adapter in any entry fails.
The shared-to-host exception remains the launch/command-line.ts re-export until launch assembly moves into the entry.
