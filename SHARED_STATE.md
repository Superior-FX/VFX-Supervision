# Shared State — Build Activity Log

Auto-generated, append-only log of commits made to this repo, attributed by
machine — see `.githooks/dev-identity.json` for the hostname → developer
map. Populated automatically by the `post-commit` git hook. Don't edit by
hand; if you need to add your own machine to the map, see
`.githooks/README.md`.

Setup is automatic: running `npm install` in `vfx-supervision-app/` points
git at the shared hooks directory. If that didn't happen for some reason,
run `git config core.hooksPath .githooks` from the repo root.

---
- 2026-09-10T22:31:39-05:00 — **Will Cox** (Atom-Smasher) — `b4f937a` Finish Enter-key support: convert ShotCard and ArtistDirectory
- 2026-09-11T01:53:58-05:00 — **Will Cox** (Atom-Smasher) — `5931cb4` Scene-first shot tracking, split shot description, DMP task, artist rename cascade
- 2026-09-11T01:54:28-05:00 — **Will Cox** (Atom-Smasher) — `e2a826a` Add SHARED_STATE.md build-activity log via a shared post-commit hook
- 2026-09-11T02:14:40-05:00 — **Will Cox** (Atom-Smasher) — `dd21745` Log the SHARED_STATE hook's own commit
- 2026-09-13T01:03:31-05:00 — **Will Cox** (Atom-Smasher) — `1ac5059` Post Reports: shot collapse/expand, multi-artist tasks, folder fixes
- 2026-09-13T01:12:59-05:00 — **Will Cox** (Atom-Smasher) — `38016e4` Pin dev-server port and add full data export/import
- 2026-09-13T01:33:55-05:00 — **Will Cox** (Atom-Smasher) — `968a8cb` Real Superior-FX logo, Home nav link, folder-backed export/import
- 2026-09-13T02:58:05-05:00 — **Will Cox** (Atom-Smasher) — `ca006f1` Consistent shot sorting, Artist Report rework, Upload Shot rebuild, scene deletion, and push-triggered task folders
- 2026-09-13T03:38:16-05:00 — **Will Cox** (Atom-Smasher) — `5cb8e9a` Shot Board driven by live task status; Upload Shot dedup guard
- 2026-09-18T02:45:38-05:00 — **Will Cox** (Atom-Smasher) — `c0d2a96` Fix silent folder-disconnect no-op on scene/shot delete
- 2026-09-20T00:11:29-05:00 — **Will Cox** (Atom-Smasher) — `4f0e752` Add CSV export to Post Reports for Google Sheets
- 2026-09-20T01:00:13-05:00 — **Will Cox** (Atom-Smasher) — `3eaa67c` Switch Post Reports export to a real styled .xlsx
- 2026-09-20T01:36:30-05:00 — **Will Cox** (Atom-Smasher) — `0b8ef69` Add scene rename with automatic on-disk folder rename
- 2026-09-24T01:57:12-05:00 — **Will Cox** (Atom-Smasher) — `4c6ca56` Wire up ffmpeg review-proxy pipeline and live Review & Dailies
- 2026-10-03T22:36:38-05:00 — **Will Cox** (Atom-Smasher) — `3d7b0ef` Upload Shot: versioning, sequence proxies, progress bar, undo on disk
- 2026-10-04T01:17:25-05:00 — **Will Cox** (Atom-Smasher) — `bb6f212` Upload Shot: version proxies only, vid/seq suffix, ffmpeg crash recovery
- 2026-10-04T01:24:41-05:00 — **Will Cox** (Atom-Smasher) — `182a236` Shared project-folder warning on Post Reports, Review, and Upload
- 2026-10-04T21:18:16-05:00 — **Will Cox** (Atom-Smasher) — `ae6338e` Review & Dailies: per-frame annotation tool with frame notes
- 2026-10-04T22:07:39-05:00 — **Will Cox** (Atom-Smasher) — `be93780` Review & Dailies: full screen, loop/speed, sort & filter queue
- 2026-10-04T22:32:22-05:00 — **Will Cox** (Atom-Smasher) — `a620e1e` Collapsible sidebar groups, lock pre-prod/production, VIEW buttons
- 2026-10-04T22:55:20-05:00 — **Will Cox** (Atom-Smasher) — `e6e14f6` Artist Portal: Shot Viewer replaces Shot Tracking in the sidebar
- 2026-10-05T01:05:51-05:00 — **Will Cox** (Atom-Smasher) — `8e736e3` Review: full-screen zoom/pan, supervisor HQ 4K proxy, 6K/8K stills
- 2026-10-05T16:05:02-05:00 — **Will Cox** (Atom-Smasher) — `f5c4edf` Company-wide Dashboard, plate import, version/plate viewing
- 2026-10-05T23:25:25-05:00 — **Will Cox** (Atom-Smasher) — `e92ec7a` SHARED_STATE: log 8e736e3 and f5c4edf
- 2026-10-09T23:31:47-05:00 — **Will Cox** (Atom-Smasher) — `aa2fca9` SHARED_STATE: log e92ec7a
- 2026-10-09T23:54:45-05:00 — **Will Cox** (Atom-Smasher) — `e970d02` Add ComfyUI LTX setup notes for remote use
- 2026-10-12T22:18:17-05:00 — **Will Cox** (Atom-Smasher) — `0475dbe` Footage Ingest tab, Home folder button, _proxy naming, remembered pickers
- 2026-10-12T22:29:51-05:00 — **Will Cox** (Atom-Smasher) — `2a5102a` Run ffmpeg jobs one at a time
- 2026-10-15T01:12:50-05:00 — **Will Cox** (Atom-Smasher) — `f65f7f5` Read videos from disk in ffmpeg so >2 GB plates work
- 2026-10-20T23:41:35-05:00 — **Will Cox** (Atom-Smasher) — `8d19b37` Supabase sign-in, roles and Team & Access page
- 2026-10-21T00:17:37-05:00 — **Will Cox** (Atom-Smasher) — `d3a8835` Comp Approved status: Comp Supervisor's Final flags for VFX Sup sign-off
- 2026-10-21T00:24:10-05:00 — **Will Cox** (Atom-Smasher) — `b20f1ac` Delete requests: non-Admin deletes wait for Admin approval
- 2026-10-21T01:15:55-05:00 — **Will Cox** (Atom-Smasher) — `fb10b39` Shared project data in Supabase with live updates
- 2026-10-21T01:42:38-05:00 — **Will Cox** (Atom-Smasher) — `17e2bbc` Prepare for hosting on Vercel at app.superior-fx.com
- 2026-10-21T02:16:56-05:00 — **Will Cox** (Atom-Smasher) — `37f61b7` Tab title "Sup-FX App"; go-live guide reflects who does what
- 2026-10-21T02:27:02-05:00 — **Will Cox** (Atom-Smasher) — `a101453` Say "still syncing from Google Drive" instead of "moved or deleted"
- 2026-10-21T02:56:11-05:00 — **Will Cox** (Atom-Smasher) — `a2e8cd8` SHARED_STATE: log e970d02 through a101453
- 2026-10-21T23:31:07-05:00 — **Will Cox** (Atom-Smasher) — `845f174` SHARED_STATE: log a2e8cd8
- 2026-10-21T23:35:40-05:00 — **Will Cox** (Atom-Smasher) — `1332633` Add Jon's setup steps for the Sup-FX App
- 2026-10-24T17:34:09-05:00 — **Will Cox** (Atom-Smasher) — `1aa3945` Only list artists approved for a task's type in the assign dropdown
- 2026-10-24T17:34:09-05:00 — **Will Cox** (Atom-Smasher) — `d2262bf` SHARED_STATE: log 845f174 through latest
- 2026-10-24T18:55:01-05:00 — **Will Cox** (Atom-Smasher) — `1c5dc61` Add Support tab with a step-by-step app walkthrough
- 2026-10-27T23:24:52-05:00 — **Will Cox** (Atom-Smasher) — `9e0b4ac` Import a VFX list spreadsheet when creating a project
- 2026-10-28T01:24:34-05:00 — **Will Cox** (Atom-Smasher) — `891dc62` Export thumbnails and pick which columns go in the shot list
- 2026-10-28T02:57:15-05:00 — **Will Cox** (Atom-Smasher) — `4db17f7` SHARED_STATE: log d2262bf through 891dc62
- 2026-11-07T15:03:55-06:00 — **Will Cox** (Atom-Smasher) — `6b82ae7` List shots in shot-code order on Artist Report and Shot Board
- 2026-11-07T15:15:55-06:00 — **Will Cox** (Atom-Smasher) — `9fa708e` Sort every shot list by shot code
- 2026-11-07T15:24:20-06:00 — **Will Cox** (Atom-Smasher) — `27d4bcd` Show shot thumbnails on Artist Report with taller rows
- 2026-11-07T15:26:28-06:00 — **Will Cox** (Atom-Smasher) — `4c7ef1d` SHARED_STATE: log 4db17f7 through 27d4bcd
- 2026-11-07T16:17:27-06:00 — **Will Cox** (Atom-Smasher) — `d294048` Rename Roto / Paint task to Roto / Paint / Matte
- 2026-11-07T16:48:31-06:00 — **Will Cox** (Atom-Smasher) — `137fde6` SHARED_STATE: log 4c7ef1d through d294048
- 2026-11-07T18:15:07-06:00 — **Will Cox** (Atom-Smasher) — `4db9c37` Show shot thumbnails on collapsed scene bars; bigger shot thumbs
- 2026-11-07T18:15:11-06:00 — **Will Cox** (Atom-Smasher) — `8d5b7d9` SHARED_STATE: log 137fde6 through 4db9c37
- 2026-11-10T23:42:32-06:00 — **Will Cox** (Atom-Smasher) — `26c9de0` Add Post-Supervisor role (Producer rights, own footage notes only)
- 2026-11-14T21:07:45-06:00 — **Will Cox** (Atom-Smasher) — `2d49d2b` SHARED_STATE: log 8d5b7d9 through 26c9de0
- 2026-11-20T22:54:23-06:00 — **Will Cox** (Atom-Smasher) — `af53a47` Add client review links shared from Google Drive
- 2026-11-21T20:11:08-06:00 — **Will Cox** (Atom-Smasher) — `e014ba0` Open Upload Shot pickers on click; list tasks not started yet
- 2026-11-21T20:25:46-06:00 — **Will Cox** (Atom-Smasher) — `9fde16f` Add/remove tasks from the Dashboard via right-click on a shot tile
- 2026-11-21T20:34:29-06:00 — **Will Cox** (Atom-Smasher) — `599abbe` Time out a hung scene-folder create; allow adding the scene without it
- 2026-11-21T20:44:20-06:00 — **Will Cox** (Atom-Smasher) — `2ded6ce` Time out hung folder permission checks; report scene/shot folders not found
- 2026-11-21T22:46:48-06:00 — **Will Cox** (Atom-Smasher) — `ceeade1` Let clients leave notes, drawings and approvals on review links
- 2026-11-21T22:58:12-06:00 — **Will Cox** (Atom-Smasher) — `a8b7a53` Add Pending Client Review status; remember the Google Drive sign-in
- 2026-11-21T23:15:35-06:00 — **Will Cox** (Atom-Smasher) — `5802534` Show Artist Report as a grid of shot cards
- 2026-11-25T00:09:33-06:00 — **Will Cox** (Atom-Smasher) — `5a3484a` Add Unfinal: send a finaled task back to Review as Pending
- 2026-11-25T00:12:28-06:00 — **Will Cox** (Atom-Smasher) — `fc5aabe` SHARED_STATE: log 2d49d2b through 5a3484a
- 2026-11-25T00:35:21-06:00 — **Will Cox** (Atom-Smasher) — `c9dc260` Add Spreadsheet tab to Post Reports as the default view
- 2026-11-25T00:41:35-06:00 — **Will Cox** (Atom-Smasher) — `43ab5f2` Reorder Post Reports spreadsheet columns
- 2026-11-25T00:52:47-06:00 — **Will Cox** (Atom-Smasher) — `eb8caec` Match the shot-list export to the Spreadsheet column order; add Export for picker
- 2026-11-25T01:02:35-06:00 — **Will Cox** (Atom-Smasher) — `c96d4be` Add Submitted version, Client notes and Internal notes columns to the Post Reports spreadsheet
- 2026-11-25T01:37:08-06:00 — **Will Cox** (Atom-Smasher) — `291893d` Save supe notes with Revise/Final; edit supe notes from the spreadsheet
- 2026-11-25T02:43:56-06:00 — **Will Cox** (Atom-Smasher) — `599e45e` Add Edit Viewer: every shot's latest submission played as one cut
- 2026-11-25T02:49:17-06:00 — **Will Cox** (Atom-Smasher) — `786d8ea` SHARED_STATE: log fc5aabe through 599e45e
- 2026-11-25T03:02:24-06:00 — **Will Cox** (Atom-Smasher) — `ee49404` Catch unfinished videos on upload; Unfinal in the Dashboard; color submitted versions by status
- 2026-11-26T01:22:16-06:00 — **Will Cox** (Atom-Smasher) — `0a7479d` Open submissions in Shot Viewer from the spreadsheet's Submitted version and Client notes
- 2026-11-26T01:28:04-06:00 — **Will Cox** (Atom-Smasher) — `9a4582d` Retrigger Vercel deploy (0a7479d was not picked up)
- 2026-11-26T01:44:08-06:00 — **Will Cox** (Atom-Smasher) — `aa0e7b2` SHARED_STATE: log ee49404 through 9a4582d
- 2026-11-26T02:15:25-06:00 — **Will Cox** (Atom-Smasher) — `b14276d` Keep client notes until the client comments on a newer version; show older revisions' notes
- 2026-11-26T02:17:58-06:00 — **Will Cox** (Atom-Smasher) — `30e4beb` SHARED_STATE: log aa0e7b2 through b14276d
- 2026-11-29T22:35:47-06:00 — **Will Cox** (Atom-Smasher) — `e10c67e` Add Client Notes status, set automatically when the client leaves notes on the submitted version
- 2026-11-29T23:29:56-06:00 — **Will Cox** (Atom-Smasher) — `4e3ffcf` Client Approved + Pending DI Approval (builds submissions/<shot>/ folder); Approved-with-notes counts as Client Notes; Sort by + Show pickers in Review & Dailies and Shot Viewer
- 2026-11-29T23:55:13-06:00 — **Will Cox** (Atom-Smasher) — `6dad1de` Shot Viewer: client notes per version, notes hidden once the artist's work on the shot is Final; supe notes stay on their own version
- 2026-11-30T00:37:38-06:00 — **Will Cox** (Atom-Smasher) — `b0e687d` Bulk Assign in Post Reports; version pills match Tasks + green Client Approved; grey addressed Changes requested; client note timestamps; unnoted drawings don't undo an approval
- 2026-11-30T00:50:33-06:00 — **Will Cox** (Atom-Smasher) — `45fad16` Move auto Client Notes back to Client Approved when nothing on the version counts as notes any more
- 2026-11-30T00:52:33-06:00 — **Will Cox** (Atom-Smasher) — `7325c48` SHARED_STATE: log 30e4beb through 45fad16
- 2026-11-30T00:57:19-06:00 — **Will Cox** (Atom-Smasher) — `8239622` Show submit date + time on submitted versions (spreadsheet, xlsx export, version pickers)
- 2026-11-30T01:01:12-06:00 — **Will Cox** (Atom-Smasher) — `e28c566` Spreadsheet: numeric date (MM/DD/YYYY) under each submitted version's timestamp
- 2026-11-30T01:03:46-06:00 — **Will Cox** (Atom-Smasher) — `d2123e8` xlsx export: numeric date (MM/DD/YYYY) alongside each submitted version's timestamp
- 2026-12-01T01:52:56-06:00 — **Will Cox** (Atom-Smasher) — `916565e` Delivery: versioned render/v###/ folders; Pending DI copies renamed full-res + completeness check
- 2026-12-01T10:26:28-06:00 — **Will Cox** (Atom-Smasher) — `e92725d` Delivery page: move Pending DI shots into deliveries/<date>/<shot>/ with optional delivery sheet
- 2026-12-03T00:45:36-06:00 — **Will Cox** (Atom-Smasher) — `d22c87d` SHARED_STATE: log e92725d
- 2026-12-08T14:57:58-06:00 — **Will Cox** (Atom-Smasher) — `1345668` Review: open the right shot when two shots share a task id; repair duplicate task ids
- 2026-12-08T15:34:12-06:00 — **Will Cox** (Atom-Smasher) — `ce68be1` Upload Shot: ask before leaving an unsubmitted upload; mark never-submitted versions
- 2026-12-08T16:31:17-06:00 — **Will Cox** (Atom-Smasher) — `49cfd8e` SHARED_STATE: log 1345668, ce68be1
- 2026-12-09T00:26:45-06:00 — **Will Cox** (Atom-Smasher) — `05e65a0` Submit waits for the cloud and verifies; saves merge instead of overwriting
- 2026-12-09T00:42:59-06:00 — **Will Cox** (Atom-Smasher) — `6e6bec5` Saves: never give up on a moving record; carry the merge baseline safely
- 2026-12-10T00:29:58-06:00 — **Will Cox** (Atom-Smasher) — `cb87cd0` Back off when the database struggles: throttle re-reads, retry dropped saves
- 2026-12-10T12:42:19-06:00 — **Will Cox** (Atom-Smasher) — `eb3de4c` SHARED_STATE: log 49cfd8e, 05e65a0, 6e6bec5, cb87cd0
- 2026-12-10T21:19:24-06:00 — **Will Cox** (Atom-Smasher) — `f4e9348` Shot Viewer: annotated frame notes in red so they stand out
- 2026-12-10T21:27:06-06:00 — **Will Cox** (Atom-Smasher) — `ccef3e2` Shot Viewer: client's frame notes in red too
- 2026-12-11T01:20:25-06:00 — **Will Cox** (Atom-Smasher) — `abfded3` Stop the endless save loop that was overloading the database
- 2026-12-11T02:13:23-06:00 — **Will Cox** (Atom-Smasher) — `18559a5` Name review proxies with the internal version first: i014_v003
- 2026-12-11T03:05:30-06:00 — **Will Cox** (Atom-Smasher) — `4d6607a` SHARED_STATE: log eb3de4c, f4e9348, ccef3e2, abfded3, 18559a5
- 2026-12-11T03:10:45-06:00 — **Will Cox** (Atom-Smasher) — `e6ac39c` Unfinal from Review & Dailies, and from the spreadsheet's Final pills
- 2026-12-11T03:17:19-06:00 — **Will Cox** (Atom-Smasher) — `72e8f0c` Pending DI: ask whether to create full-res, and let it be undone
