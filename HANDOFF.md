# Hardline implementation handoff

## Resume here

Read this file and HARDLINE.md, then run `git status --short`, `git log -4 --oneline`, and check GitHub Actions for the active release run. Work on main. Generated builds, browser captures, tool installations and logs stay in ignored target/. This workspace is arm64 macOS 27.3. Remote `origin` is `https://github.com/felipepkgs/hardline.git`.

## Release delivery progress (2026-11-30)

- Release/version automation, the static product site and Pages workflow are committed and pushed. The site is live at <https://felipepkgs.github.io/hardline/>. The Pages workflow succeeded on run 46419106331.
- The separate public tap is <https://github.com/felipepkgs/homebrew-hardline>. It contains the Cask and install/uninstall documentation. Its checksum is still a placeholder until the first release artifact is published.
- The release workflow versions from `Cargo.toml`, syncs `tauri.conf.json` and `Cargo.lock`, auto-increments patch after a released tag, builds macOS Apple Silicon and Windows x64, publishes both ZIPs, and updates the tap when the `HOMEBREW_TAP_TOKEN` Actions secret is set.
- First CI attempt exposed missing Windows `icons/icon.ico`; added the multi-size icon in `8c4608e`. Second attempt reached validation but the loopback upload test hit its 20-second deadline; increased that test’s network wait to 60 seconds in `114e52c` (local test passes).
- Both macOS and Windows builds succeeded in run 46423961246. Publishing failed after it pushed tag `v0.1.0` because artifacts were extracted into subfolders. That tag has no GitHub Release yet. Commit `f0bf136` merges artifacts into the workspace and decides patch bumps from existing GitHub Releases, so it can recover the incomplete `v0.1.0` tag.
- Run 46426906319 also built both targets, but checkout cleaned the downloaded ZIPs before publishing. Commit after that run reorders checkout before artifact download. Current retryable run is the one triggered by this workflow fix; get its ID with `gh run list --limit 3` and keep it active. Once it completes, confirm Release `v0.1.0`, populate the tap with the real app ZIP SHA-256, and audit the Cask.
- After release succeeds: download `Hardline.app.zip`, calculate SHA-256, replace the placeholder in `target/homebrew-hardline/Casks/hardline.rb`, run Homebrew Cask audit if available, and push the updated tap. Add a Windows download link to `docs/index.html`, change the “being validated” copy, deploy Pages, and check the live link.
- Automatic cross-repo tap updates need a fine-grained PAT scoped only to `felipepkgs/homebrew-hardline` with `Contents: read and write`, saved as `HOMEBREW_TAP_TOKEN` in Hardline’s Actions secrets. Do not use the broad local `gh` credential as the workflow secret.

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
5. The Windows x64 build has compiled far enough to reveal the missing icon; confirm the next release run completes and publishes the ZIP. No real Windows machine launch has been checked. Do not report notarized distribution.

Run `npx --yes @tauri-apps/cli@2 dev` or `npx --yes @tauri-apps/cli@2 build --bundles app` from the project root. The frontend check tools reside under ignored `target/qa`. Rust dependencies are recorded in Cargo.lock. Local build output is ignored by Git.
