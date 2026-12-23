---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T13:57:56-08:00
---

# A copied hub still names the real folders

`clones`, `moves` and `runs` hold absolute paths. A move that runs on a copy of `hub.sqlite` puts away the files of the real clones, whatever `SPEC_HUB` says.

To rehearse on real data: copy the hub with `sqlite3 … ".backup"`, copy each clone's `spec-board` files, rewrite `common_dir` and `main_dir` in the copy to the copied folders, print them, and run the script under `sandbox-exec` with writes allowed only inside the copy. Done like that on December 23 the second move took 27 ms for four clones, all 81 claims matched and all publishing files were finished.
