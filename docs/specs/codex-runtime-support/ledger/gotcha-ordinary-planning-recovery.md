---
kind: gotcha
applies-to: [phase 6a, phase 6]
created: 2026-12-15T22:46:09-08:00
---

# A refused write and a missing progress file need different evidence

Ordinary planning writes phase prose before it applies the draft. A new prep or create request protects that prose even if progress is missing. A retry of the original approved command in the author conversation tests a different path. See `runtime/codex/ordinary-planning.ts` and `tests/ordinary-planning.ts` under `skills/spec/tools/`.

On writer refusal, stop and preserve the ownership record, draft and edits. After the owner resolves the conflict, recheck the original request and current inputs. If a send may have happened, check the authoritative board first. In `commands/plan.ts` the board write precedes the exclusive creation of `progress.md`. Missing progress alone never proves that publication failed.

Check the revised guide after apply and before committing it. The board can already hold the draft status while HEAD still contains prep. A fixture with only a heading misses this transition. If validation fails here, preserve the existing plan and compare its tasks with the approved draft before completing the remaining prose publication.
