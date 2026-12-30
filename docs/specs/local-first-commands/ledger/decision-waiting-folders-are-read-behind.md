---
kind: decision
applies-to: [phase 6a+]
created: 2026-12-29T23:13:55-08:00
---

# No command, tick or page reads a folder whose turn has come. A process behind it does

`readWaitingFolders` reads up to eight, one after the other and with one thread. Since phase 7a that holds for crew ticks and the board page too, so the option `turnsLater` is gone.

- Two ways start it: a look at the remote (`lookSoon`), and `readFoldersSoon` with `--folders`, which asks nobody else. The second has a turn per **clone** and minute, because a look at the remote is one per project and reads the folders of one clone only. A folder that couldn't be read holds a phase until it is read.
- `boardObserver` asks for it after every look but the check before a start, also when the board can't be put together. Background ticks pass no command, so `dispatch.ts` is the wrong place.
- **Only this process uses one thread.** A folder that is not in memory takes 2 to 3 s with one, 9 s on a busy Mac, and 0.5 s with all. So it has 25 s instead of 10, and whoever waits for a read keeps all threads.
- The own folder in `list`, and folders with a new commit or a session that stopped, are still read at once.
- The process behind doesn't know who is at work. It keeps `busy` as it was. Edits of a session that came and went between two looks show when the folder's turn comes, about nine minutes with 72 folders. A start reads everything.
- macOS remembers 263,000 files and a CRM folder has 84,000. Eight folders push each other and the main folder out every time.
- Previews ask the hub which branches origin has (`crew/listed-branches.ts`). A start still asks origin (`crew/origin-branches.ts`).
- Loading only the specs around the named one saves 40 to 100 ms of 700 to 900. It was built, measured and taken out.
