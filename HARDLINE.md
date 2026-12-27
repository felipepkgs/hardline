# Build Hardline

Hardline is a lightweight Rust BitTorrent desktop client. The original HTML prototype is a historical reference. Use the desktop UI in ui/ and the requirements below for current behavior.

## Platform and architecture

Ship macOS on Apple Silicon first. Keep the engine, application state, and frontend portable to Windows. Use Tauri 2 with the system webview, a small local frontend, and an embedded Rust engine such as librqbit. Keep platform integration behind small adapters for notifications, file reveal, Trash or Recycle Bin, and folder permissions. Use platform paths and keyboard shortcuts (Command-V or Ctrl-V). Keep macOS-specific dependencies target-gated. Record Windows build status separately; an unverified target is not a supported release.

Rust owns the session, settings, filesystem operations and completion events. The UI issues commands by torrent ID and renders snapshots. Keep disk and network work off the UI thread. Early on, exercise magnet metadata resolution, .torrent ingestion, pause/resume, session restoration and stopping an individual completed torrent. Measure release bundle size and idle memory use. Prefer few dependencies and no bundled browser or background daemon.

## Core interactions

- One real, persistent queue. Accept magnet links by drop, paste or Add, and .torrent files by drop or picker. Keep a visible drop area and accept drops anywhere. Deduplicate matching info hashes.
- Choose and remember a default destination. Changes affect future downloads. Preserve existing torrents' destinations.
- For multi-file torrents, wait for an explicit selection or download all files automatically after 45 seconds. Enable the default-on behavior in Settings; preserve manual selection and file ownership checks.
- Append new transfers in queue order. Allow reordering, Download now, global pause preserving individual pauses and temporary slow mode. Persist file selection for multi-file downloads before reserving paths.
- Support global bandwidth caps and time or ratio limits for seeding. Show transfer details, native right-click actions and macOS Dock progress. Confirm external magnet and torrent opens.
- Show the payload icon, name, downloaded/total size and transfer speed. Put progress state and direction on one line below each torrent's metadata: downloads use the theme's active color and fill left to right, active seeding uses a green “↑ Seeding” line, and paused or queued work stays labeled. Keep the line inside the torrent content column, with seed and action controls in a separate trailing column. Display “Finding metadata” while resolving. Support pause, resume and reveal in Finder or Explorer.
- Clamp titles to two lines and retain the full name for assistive technology and the actions dialog. Use KiB/s below 2 MiB/s and one decimal place in MiB/s above or at that threshold.
- Show the recovery step inline and keep technical details in Actions. On retry, verify recorded file identities before reopening storage. On exFAT, automatically recheck and resume when only device or inode numbers changed and the saved creation time, destination and size checks still pass. Require review for an ambiguous replacement. Keep Trash tied to the original identity.
- Default to 64 peers per torrent. Warn about file limits when selecting 128. Existing handles retain their limits until restarted.
- Seed after completion defaults off. Copy the global preference into each new torrent, allow individual overrides from the list, and persist them. Turning off seeding on a completed row stops its uploads. Ordinary uploads during download are expected. Completed torrents stay visibly complete while seeding.
- Native completion notifications default on. Deliver once at completion, including when seeding continues. Never notify again on reopen or recheck. Clicking reveals the download.
- “Remove from list” stops and forgets the torrent and keeps its data. “Remove and delete files…” confirms by torrent name and preferably moves owned data to Trash or Recycle Bin. Validate paths against that torrent’s recorded destination. Protect unrelated or shared files and the download root.
- Classify payload icons from real metadata: unknown, folder, archive, video, disc image or game. Require strong game evidence, such as a recognizable manifest.

## Visual design

Use one compact list across four persistent themes. Liquid Glass is the default, following system appearance with adjustable background opacity and native material on macOS. Keep text and controls legible at every setting. Directive uses off-white, crisp borders, restrained mono type and red payload icons. Finch uses a flat #1A1A1A background, dotted #525252 row separators, regular Electrolize with letter spacing, gray controls and square outline file icons. Use yellow for active transfers, muted gray for paused, green for complete and red for errors. Completed Finch rows have no tint or accent stripe. Construct uses green terminal type, a generous shared left inset, and a background tint without a left border for completed rows. Mark completion with a check and use a tint outside Finch. Keep the visible drop area and omit fictional system headlines and monitoring panels.

Bundle offline Icons8 assets under suitable redistribution terms, with linked attribution in About. Prototype symbols are placeholders. Use redistributable or system fonts with local fallbacks.

## Delivery

Provide a runnable macOS .app and README with prerequisites, dev/release commands, output path and platform status. Verify a small freely distributable torrent with a controlled local seeder when practical. Cover restart/resume, global and per-torrent seeding, notification deduplication, both removal actions and survival of adjacent unrelated files. Inspect all themes at narrow and normal widths, especially progress alignment and offline icons. Report actual OS, bundle size, verified behavior and outstanding limitations.
