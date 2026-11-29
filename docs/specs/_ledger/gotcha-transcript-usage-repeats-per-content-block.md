---
kind: gotcha
paths: [skills/spec/tools/sessions/**, skills/spec/tools/hooks/**]
seen-in: [safe-to-close]
created: 2026-11-28T20:08:56-08:00
---

# A transcript repeats one API message's usage on every content-block line: take the last line, never sum

Claude Code writes one JSONL line per content block, and each line of one assistant message carries the same `message.id` and the same `message.usage`. The context size is `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` of the last assistant line; summing lines multiplies it. Skip lines whose usage is all zero (synthetic messages) and `isSidechain: true` lines.

Read the tail, not the file: a 700K session's transcript is ~6 MB, and one screenshot tool result line can pass 256 KB, so read growing chunks (`sessions/usage.ts`: 256 KB → 1 MB → 4 MB) and drop each chunk's cut first line. Checked against a live transcript on 2026-11-28.
