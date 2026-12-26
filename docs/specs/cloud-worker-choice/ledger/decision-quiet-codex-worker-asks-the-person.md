---
kind: decision
applies-to: [phase 2, 3, load-bearing]
created: 2026-12-26T01:05:54-08:00
---

# A quiet Codex Cloud worker is reported to the person and never replaced

Named launches and moves to Codex Cloud are enabled without proof that a late approval is visible after disconnect. Anton chose this on 2026-12-26 in his Claude chat, over keeping Codex Cloud off until the plugin can see such a wait:

> A. Turn it on now, with one simple rule (my pick). If a cloud agent goes silent, the plugin never starts a second one. It sends you a message like: "Phase 3 has been quiet for 20 minutes, it may need you", with a link. You open it and answer.
> Downside: that agent sits idle until you look.

- Silence alone never ends a Codex Cloud worker, gives back its claim, starts another one here or in a cloud, or moves the phase. Only the person's word, the worker's own hand-off or proof of its end does.
- After about 20 minutes without a sign the crew says so once, in plain words, with the link to its chat. A new sign of life clears it.
- Only phases the person names go there. Automatic refills stay refused until phase 3.
- Seeing the wait itself comes later. The lead is the read-only `Client::read_thread` in Codex's cloud client. It has no CLI route yet.

What it protects against is two workers on one phase. No approval wait was seen in the phase 1a trial or in the later no-write start.
