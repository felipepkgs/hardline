# Hardline implementation handoff

## Resume here

Read this file and HARDLINE.md, then run `git status --short` and `git log -4 --oneline`. Work on main. Generated builds, browser captures, tool installations and logs stay in ignored target/. This workspace is arm64 macOS 27.3. There is no remote configured.

## Architecture and decisions

- Tauri 2 and one embedded librqbit session. Rust owns queue state, saved settings, completion and removal. The UI sends commands by info hash and renders snapshots.
- Versioned JSON state and per-torrent cached metainfo are atomically persisted. Downloads go into a user-selected destination. Existing files are protected by create-new reservation. Delete only moves individually verified app-owned files into Trash. It never recursively trashes the destination directory.
- The keyed system-webview list defaults to Directive. Finch and Construct are in Settings. Hints rotate every 15 seconds while visible, stop when focused or hovered, and become manual under reduced motion.
- macOS window close hides the app, Dock reopen shows it, and Quit stops the engine. A macOS UserNotifications adapter delivers a notification after completion state is persisted and reveals the finished download on click.
- No first-run README screen or window-close confirmation. The code is the UI source of truth.

## Verified

- `cargo test --locked`: two passing tests. A local tracker and embedded peer verify magnet intake, `.torrent` import, duplicate prevention, pause/resume, global and per-torrent seeding, actual upload of the enabled torrent after session restart, deletion and adjacent-file preservation.
- `cargo clippy --locked --all-targets -- -D warnings` and `cargo fmt --check` passed.
- `node tests/frontend.cjs` passed the three themes at 390 px and 900 px, loaded assets, aligned progress bars, row focus, seeding controls, and hint timing with reduced motion.
- macOS arm64 `.app` release bundle built at 16.86 MiB (17 MiB rounded by `du`). `file` confirms an arm64 Mach-O. The signed app passes strict `codesign --verify --deep --strict`. Launched the app, checked Settings and existing queue rendering, closed with Command-W, confirmed the app process stayed up, then reopened and confirmed the queue restored. A process sample showed 21 MiB RSS for the Rust app process. The separate webview process was not measured.
- Icons8 image assets and the app icon are local. The license is in `ui/icons/LICENSE.md`.

## Finish or resume checks

1. Re-run `codesign --verify --deep --strict target/release/bundle/macos/Hardline.app` after changes. Test notifications and clicks with an isolated disposable queue before delivery.
2. Re-run the loopback test after queue changes. Rebuild with `npx --yes @tauri-apps/cli@2 build --bundles app`.
3. Re-run `node tests/frontend.cjs` and review captures under `target/ui-check/` after UI changes.
4. Review `git diff --check` and `git status --short`. Commit the final implementation and README.
5. Keep Windows unverified until built and exercised on Windows. Do not report notarized distribution.

Run `npx --yes @tauri-apps/cli@2 dev` or `npx --yes @tauri-apps/cli@2 build --bundles app` from the project root. The frontend check tools reside under ignored `target/qa`. Rust dependencies are recorded in Cargo.lock. Local build output is ignored by Git.
