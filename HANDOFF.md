# Hardline implementation handoff

## Resume here

Read HARDLINE.md and check `git status -sb` and `git log -4 --oneline`. Use a local working branch and focused commits. Run the README checks locally. Only push, bump versions, tag, publish or update Homebrew with explicit release approval. Matching pushes to main can trigger releases automatically.

Keep generated builds, tooling and test captures under ignored target/. For a standalone app use a separate Tauri identifier, product name and queue. Leave the installed app and its session lock alone. Use fixture data for public screenshots.

## Current work

- Review branch `review/hardline-quality`. Improve transfer recovery, error reporting, queue locking, Settings, opacity and desktop themes. Refresh fixture screenshots and validate locally.
- Windows runtime, native notification clicks and external drive recovery require platform testing.

## Architecture and decisions

- Tauri 2 and one embedded librqbit session. Rust owns queue state, saved settings, completion and removal. The UI sends commands by info hash and renders snapshots.
- Versioned JSON state and per-torrent cached metainfo are atomically persisted. Downloads go into a user-selected destination. Existing files are protected by create-new reservation. Delete only moves individually verified app-owned files into Trash. It never recursively trashes the destination directory.
- The keyed system-webview list defaults to Liquid Glass. Directive, Finch and Construct are in Settings. Hints rotate every 15 seconds while visible, stop when focused or hovered, and become manual under reduced motion.
- macOS window close hides the app, Dock reopen shows it, and Quit stops the engine. A macOS UserNotifications adapter delivers a notification after completion state is persisted and reveals the finished download on click.
- No first-run README screen or window-close confirmation. The code is the UI source of truth.

## Published history

- Commit `2ab1179` contains the theme/peer/speed/title/duplicate changes; commit `2f26756` adds actionable errors. Release run `50711095496` succeeded and published v0.1.3 for macOS and Windows.
- Homebrew tap commit `f03e0ac` updates the Cask to v0.1.3 with the verified macOS asset SHA. `brew audit --cask --strict --online felipepkgs/hardline/hardline` and `brew fetch --cask --force felipepkgs/hardline/hardline` passed. Do not replace/quit the user’s already-running `/Applications/Hardline.app` during local verification.

The release workflow synchronizes Cargo, Tauri and the lockfile. Automatic tap updates require HOMEBREW_TAP_TOKEN with write access limited to felipepkgs/homebrew-hardline. See README.md for installation and release details.
