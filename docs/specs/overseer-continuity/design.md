# Keeping a crew going across conversations

## What Anton experiences

He starts a crew once, for one spec or the whole board. When the overseer's chat gets long, it finishes the decision it is on and moves the crew to a fresh chat in the same app. The workers don't notice. What he said earlier still counts.

```text
start once → run the crew → 650K tokens: finish the decision, note what is new
                 ↑                               ↓
                 │                    a fresh chat starts and reads the briefing
                 │                               ↓
                 └──── it takes the crew over in one change, paused stays paused
```

## An example across three chats

1. Anton says "Keep both reports private. Use the new format for the weekly report." A worker starts on each report.
2. He corrects the weekly format. The weekly worker is told, the daily one is not. The crew moves to chat 2, which knows the correction and the reason.
3. While it moves to chat 3 he says "Finish the weekly report and pause." The crew is paused at once, the weekly worker finishes, and chat 3 starts nothing new. Both reports are still private.
4. He comes back, opens chat 3 and reads five lines: done, running, stuck, what is needed from him, what comes next.

## What he sees

Every message and chat title names the crew. Titles count up: `reports oversee-crew 3`.

| Situation | Text |
| --- | --- |
| The crew moved | `Reports crew: moved to a new chat, "reports oversee-crew 3". 2 workers running. PRs still wait for your review.` |
| All workers are busy | `All workers are busy. The next task starts when one finishes.` |
| It needs a decision | `Reports crew needs you: release the weekly report now? Answer in "reports oversee-crew 3".` |
| Finish and pause | `Phase 7 is done. The reports crew is paused.` |
| Take over and explain first | `I have the reports crew. It is paused. Done: … Left: … I suggest: …` |
| The new chat did not start | `The new chat didn't start: <reason>. I'm still running the reports crew.` |
| It started but did not take over within 10 minutes | `The new chat can't take the crew over any more: … I'm still running the reports crew.` |
| A worker's end is unclear | `I can't tell yet whether the weekly report worker finished. I'm checking before I redo anything.` |
| A message was not noted before the move | The new chat reads it in Anton's own words. It asks only when it can't tell what was meant. |
| He writes in the old chat | `This crew runs in "reports oversee-crew 3" now. I passed your message on.` It counts as if he had written it there |
| The new chat can't be reached at that moment | `This crew runs in "reports oversee-crew 3" now. It reads your message when you open it.` |
| He returns after hours | `Done: … Running: … Stuck: … Needs you: … Next: …` |
| He asks "what are you holding me to?" | The current instructions, in his words, with the reason and what each one replaced |

## When Anton is away

- A move that works sends no notification. It is one line in the old chat.
- Something that needs him goes to the board as a question and to his phone as a push notification, once. This is the crew's existing rule, and a move doesn't change it.
- A move that fails leaves the old overseer in charge. It tries again at its next reminder, an hour later at the earliest. After the app has summarized the chat, it reads the briefing again instead of trusting the summary. If the move still fails then, he gets one notification.

## Decisions

| Decision | Chosen | Strongest alternative | Why |
| --- | --- | --- | --- |
| When this is built | After `fast-spec-operations` is finished | Alongside it, on today's run files | Anton, December 22. That spec replaces the run files, the takeover and the worker adapter this would otherwise be built on |
| When the crew moves | 650,000 tokens, or 32,000 before the end of a smaller window | The app's own summary | Anton chose 650K. The largest jump between two readings was 18,748 tokens when this was chosen. The [Codex trial](research/phase-4/2026-12-24-trial.md) saw one of 40,471, so in a small window a single step can pass the mark and the end. Then the app summarizes first, and the crew moves after that |
| No reading of the size | Stay in the chat. Move once the app has summarized it | Move after every decision | A broken reading would open a new chat every few minutes |
| What is remembered | Each instruction in his words, noted when he gives it | A summary written at the end, or the last 30 messages | A crash prevents a last summary, and early corrections fall out of the last 30 |
| Where it is kept | In the hub on this machine | The shared board, or a private folder of its own | Private words stay off GitHub, and the hub already has the safe writes, the owner and the recovery |
| Who takes over | The new chat itself, through the ordinary takeover | The old chat hands it over | One path changes the owner. The old one stays in charge until that moment |
| How the new Claude chat starts | In the background, then a tab opens that shows it | In a new terminal tab | A missing terminal then can't stop the crew |
| How the new Codex chat starts | Where the old one lives. Desktop opens it and shows it | On Codex's shared server, without touching Desktop's window | Then he could read his overseer in Desktop and not answer it. ChatGPT's window jumps to the new chat for that, and the focus goes back at once |
| Permissions of the new chat | The same as the old chat's. If they can't be read, no move | The workers' | A move grants nothing new |
| If the move breaks halfway | Running the same command again finishes it, or cancels it after 10 minutes | A second background process that watches moves | The old overseer is still there to run it |
| What he types in an old chat | It counts, approvals too | He has to repeat it in the new chat | The chat's history proves that he typed it |
| A correction for one part | It replaces the old instruction there and nowhere else | It replaces it for everyone | The daily report keeps its format when only the weekly one changes |
| Pausing | The crew's own state, untouched by a change of overseer | Tied to the overseer who asked | Today a takeover loses a pause. We reproduced it on 2.99.0 |

## Out of scope

Moving a crew to the other app (`fast-spec-operations` owns that), more workers, clearing out old chats, and wider review or release rights. Old chats stay open and are never closed for him.
