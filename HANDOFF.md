# Hardline handoff

## Resume here

Read [HARDLINE.md](HARDLINE.md) for app requirements and [AGENTS.md](AGENTS.md) for desktop and screenshot workflows. Start with `git status -sb` and `git log -4 --oneline`. Keep build and capture output under `target/`.

## Current state

- The app has four themes. Liquid Glass is the default with adjustable opacity. Finch uses regular Electrolize, gray controls, dotted separators, colored transfer states and outline icons.
- Current branch `feature/expressive-transfer-progress` puts each torrent's direction-coded progress line under its metadata. Downloads show `↓` and the percentage; active seeds show `↑ Seeding`. Check `target/ui-check/liquidglass-900.png` for the fictional browser preview.
- The Liquid Glass icons and the approved screenshot are merged on main. The Pages gallery uses the screenshot with the fictional Northern Skies queue.
- The capture helper layers the wallpaper behind the preview. The Swift helper, browser checks and historical HTML prototype use `tests/fixtures/demo-queue.js`. Follow [AGENTS.md](AGENTS.md) for capture and inspection.
- The macOS app is the supported target. Windows runtime behavior still needs verification on Windows.

## 2.0.0 · Unreleased

Download controls are merged into main. Keep the release workflow manual and wait for explicit approval.

- Multi-file torrents now default to selecting all after 45 seconds. The setting is persisted and can be disabled in Settings; queue-level timing continues even when the picker is closed.

- Queue order now determines priority. The scheduler in `src/scheduler.rs` handles slots, upload counters, seeding limits and Dock progress. Metadata checks and seeding do not consume download slots.
- The file picker stores original torrent indices, including gaps for padding. The engine can open every path, so keep reservation and identity checks for skipped files. Only the selected payload counts toward the free space estimate. Allow extra space for shared pieces.
- Connected seeds provide a lower bound on availability. The engine exposes no peer piece maps here. A swarm without a connected seed may still contain every piece.
- Use Cmd/Ctrl+F to filter, arrows to select, Space to pause or resume, and Enter for actions. Right-click opens native commands.
- Local checks include a loopback selective transfer and the exFAT test on /Volumes/Felipe with simulated identity change. Physical unplug and reconnect, native Dock progress, menus, cold and warm opens, and Windows registration need hands-on testing after build approval.
- Run `node tests/benchmark.cjs` after the frontend setup. One Chrome sample with 60 fictional rows used 1.00% renderer task time and 2.9 MiB of JS heap over 5.1 seconds. For the Rust sample run `cargo test --locked --config 'target.aarch64-apple-darwin.runner = ["/usr/bin/time", "-l"]' benchmark_queue -- --ignored --nocapture`. With 60 paused entries the first snapshot took 4.3 ms and peak test RSS was 13.9 MiB. Measure the packaged application separately.

## Deferred GitHub work

- The reported Release prepare job never acquired its macos-15 runner. GitHub reported ARM64 capacity pressure and internal error correlation ID 3a941ac6-b143-493d-9ee5-d74ecd39a8f0. Check the run and current tags before retrying after capacity recovers.
- Review release version races, Node 20 action deprecations and tap token scope separately. No workflow or Homebrew changes in this iteration. Wait for explicit release approval.
