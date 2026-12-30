# Phase 1: what each host delivered and what it completed

Package: this branch at version 2.119.0, loaded from source. Shop: a throwaway tea shop with a folder as origin and a hub of its own. A real author session created `loyalty-discount` and published it. The shop was then copied, so both reviews had the same plan. In both copies the source moved to `src/checkout/` after the plan was written.

## Claude Code 2.1.358, live

| | Typed in a new chat | Author answered `1` on the menu |
|---|---|---|
| Sender | none | One `launch review`, reported the launch and stayed out |
| Start | `review loyalty-discount` with guidance | The exact command that the launch printed |
| At load, before any read | Question, five briefs, reviewers, nothing cut | The same |
| Registrations | 1 | 1 |
| Council | 4 of 4 seats | 4 of 4 seats |
| Correction before the specialists | New paths and stricter input rules, plan v2 | New paths and one added test, plan v2 |
| Specialists | 5 of 5, distinct, contract word for word | The same |
| Saved | `ad4ece9`, on the local origin | `8a2d45b`, on the local origin |

- The guidance for everyone reached all four seats and all five specialists word for word. The guidance for the adversarial tester reached that role alone.
- Every seat and specialist was told that it only reads. On Claude this is an instruction for seats, which are general agents. No helper registered, committed or pushed.
- The quality reviewer had both skills in its context, structure first.
- The lead opened `plan-changes.md` and `send.md` when it changed the plan and published. It opened neither guide again.
- The host opens no terminal here, so the launch printed its command and the test ran it. No tab was observed.

## Codex, not live

This machine has no Codex. Tests cover its entry: the direct and alias request, the order of the answer, literal guidance and author context in the launch, project overrides, and one registration that ends with the reviewers or a refusal. Nobody has seen a Codex lead act on this answer or measured where Codex cuts it.

## Checked with tests only

A missing or empty guide, a broken override on both hosts, an override that changes at registration, and a long guide with a fenced example. A missing report was not provoked live.
