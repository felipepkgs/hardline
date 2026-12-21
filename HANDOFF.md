# Hardline implementation handoff

## Resume here

Read this file and HARDLINE.md, then run `git status --short`, `git log -4 --oneline`, and check GitHub Actions for the active release run. Work on main. Generated builds, browser captures, tool installations and logs stay in ignored target/. This workspace is arm64 macOS 27.3. Remote `origin` is `https://github.com/felipepkgs/hardline.git`.

## Current iteration (2026-12-20)

- Implemented Liquid Glass as the default theme with native macOS window effects (Liquid Glass on macOS 26+, HUD material fallback) and CSS fallback elsewhere. Old queue stores migrate once to the new theme and preserve their torrents and other settings.
- Added 64 peers per torrent by default and a 128-peer “dangerous” Settings choice. The chosen limit applies to new and restored torrents; already-running torrents use their current limit until restart. Settings warns that file-descriptor exhaustion can have causes beyond peer connections.
- Speeds switch to one-decimal MiB/s at 2 MiB/s. Queue titles clamp to two lines with full names available to accessibility and torrent actions. Duplicate info hashes show “Already downloading this” as a toast from add, paste and drop.
- Torrent failures now appear directly in queue rows. Missing download folders and queue-save file-open failures include actionable context, while the actions dialog retains full error details.
- `cargo fmt --check`, `cargo test --locked` (7 passed), `cargo clippy --locked --all-targets -- -D warnings`, `node tests/frontend.cjs`, and `git diff --check` passed. The macOS arm64 app build succeeded (16.89 MiB); native Liquid Glass and Settings were visually checked using a separate `dev.hardline.preview` bundle so the installed app and its session lock stayed untouched.
- Commit `2ab1179` contains the theme/peer/speed/title/duplicate changes; commit `708fbcd` adds actionable errors. The previous release workflow run `50709136199` was canceled before publication after auto-bumping `main` to v0.1.3. Push the current error-message commit to trigger a complete v0.1.3 release.
- The Homebrew tap is still v0.1.2. After v0.1.3 publishes, update its Cask SHA manually (the release workflow has no `HOMEBREW_TAP_TOKEN`) and audit it. Do not replace/quit the user’s already-running `/Applications/Hardline.app` during local verification.
- User-provided untracked `AGENTS.md` and `DESIGN.md` must remain unstaged.

## Release delivery progress (2026-11-30)

- Release/version automation, the static product site and Pages workflow are pushed. The site is live at <https://felipepkgs.github.io/hardline/>; the latest Pages deployment succeeded as run 46433749109.
- First public release `v0.1.0` is live at <https://github.com/felipepkgs/hardline/releases/tag/v0.1.0> with Apple Silicon macOS and Windows x64 ZIPs. Full CI, including both builds and publishing, succeeded in run 46430644279.
- The public tap is <https://github.com/felipepkgs/homebrew-hardline>. Its Cask version and SHA-256 match the release; `brew audit --cask --strict --online felipepkgs/hardline/hardline` passed on Homebrew 7.0.17. The verified command is `brew install --cask felipepkgs/hardline/hardline`; it auto-taps and trusts only that Cask. Downloading the app ZIP from the site is the option that requires no Homebrew.
- The release workflow reads version from `Cargo.toml`, syncs `tauri.conf.json` and `Cargo.lock`, increments patch after an existing GitHub Release, builds macOS Apple Silicon and Windows x64, and publishes both ZIPs. A manual minor/major bump works by setting an unreleased version in `Cargo.toml`.
- Automatic cross-repo tap updates still need a fine-grained PAT scoped only to `felipepkgs/homebrew-hardline` with `Contents: read and write`, saved as `HOMEBREW_TAP_TOKEN` in Hardline’s Actions secrets. It is not set. Until then, a release still publishes but the Cask version/SHA needs a manual update. Do not use the broad local `gh` credential as the workflow secret.
- CI initially found a missing Windows icon and a short loopback upload timeout; both are fixed. The publish job also needed a Git identity, merged artifact download, and checkout-before-download ordering. The successful release run verifies those fixes.

## Architecture and decisions

- Tauri 2 and one embedded librqbit session. Rust owns queue state, saved settings, completion and removal. The UI sends commands by info hash and renders snapshots.
- Versioned JSON state and per-torrent cached metainfo are atomically persisted. Downloads go into a user-selected destination. Existing files are protected by create-new reservation. Delete only moves individually verified app-owned files into Trash. It never recursively trashes the destination directory.
- The keyed system-webview list defaults to Directive. Finch and Construct are in Settings. Hints rotate every 15 seconds while visible, stop when focused or hovered, and become manual under reduced motion.
- macOS window close hides the app, Dock reopen shows it, and Quit stops the engine. A macOS UserNotifications adapter delivers a notification after completion state is persisted and reveals the finished download on click.
- No first-run README screen or window-close confirmation. The code is the UI source of truth.

## Verified

- `cargo test --locked`: three passing tests. A local tracker and embedded peer verify magnet intake, `.torrent` import, duplicate prevention, pause/resume, global and per-torrent seeding, actual upload of the enabled torrent after session restart, deletion and adjacent-file preservation.
- `cargo clippy --locked --all-targets -- -D warnings` and `cargo fmt --check` passed.
- `node tests/frontend.cjs` passed the three themes at 390 px and 900 px, loaded assets, aligned progress bars, row focus, seeding controls, and hint timing with reduced motion.
- macOS arm64 `.app` release bundle built at 16.86 MiB (17 MiB rounded by `du`). `file` confirms an arm64 Mach-O. The signed app passes strict `codesign --verify --deep --strict`. Launched the app, checked Settings and existing queue rendering, closed with Command-W, confirmed the app process stayed up, then reopened and confirmed the queue restored. A process sample showed 21 MiB RSS for the Rust app process. The separate webview process was not measured.
- Icons8 image assets and the app icon are local. The license is in `ui/icons/LICENSE.md`.

## Finish or resume checks

1. Re-run `codesign --verify --deep --strict target/release/bundle/macos/Hardline.app` after changes. Test notifications and clicks with an isolated disposable queue before delivery.
2. Re-run the loopback test after queue changes. Rebuild with `npx --yes @tauri-apps/cli@2 build --bundles app`.
3. Re-run `node tests/frontend.cjs` and review captures under `target/ui-check/` after UI changes.
4. Review `git diff --check` and `git status --short`. Keep each fix in a focused commit.
5. No real Windows machine launch has been checked. The macOS app is ad-hoc signed and not notarized.

Run `npx --yes @tauri-apps/cli@2 dev` or `npx --yes @tauri-apps/cli@2 build --bundles app` from the project root. The frontend check tools reside under ignored `target/qa`. Rust dependencies are recorded in Cargo.lock. Local build output is ignored by Git.
