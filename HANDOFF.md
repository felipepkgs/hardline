# Hardline implementation handoff

## Resume here

Read this file, HARDLINE.md, then run `git status --short` and `git log -4 --oneline`. The baseline commit 4fcf981 contains the untouched prototype. Work on main. Generated products, verification tooling and logs are under ignored target/. Development machine is arm64 macOS 27.3. No remote publication requested.

## Decisions and current code

- Tauri 2, one embedded librqbit 9.1 session. Rust queue owns saved policy, verified completion, notifications, downloaded-file identity and removal. Atomic app-data queue.json plus cached metainfo. Protect existing payloads by refusing filename collisions. Never recursively remove a payload directory.
- The system webview renders one keyed list. Directive default, Finch and Construct in Settings. Hint advances every 15 s or on activation, pauses when hidden, hovered or focused, and uses manual cycling for reduced motion.
- Closing the macOS window hides it. Dock reopen shows it. Quit stops the session. macOS-only Objective-C adapter handles native completion notification clicks.
- Created project, UI, local Icons8 assets and app icon. Initial Rust cargo check passed before replacement of the notification adapter. JS syntax passed. macOS release build started. Treat implementation as provisional until the checks below pass.

## Verification sequence

1. Check `tail -30 target/release-build.log` and `ls target/release/bundle/macos`. Rebuild with `target/qa/node_modules/.bin/tauri build --bundles app` or `npx --yes @tauri-apps/cli@2 build --bundles app`. Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`.
2. Add a deterministic two-torrent loopback test using temporary destinations, an embedded seeder and a local tracker. Exercise magnet and file intake, duplicate identity, pause/resume, completion marker, per-row and default seeding, a second peer that verifies actual upload, and stop/reopen. Ensure removal preserves neighboring data. Ship the test in Git.
3. Render the frontend with a mock IPC snapshot in a browser test at 900 and 390 px. Check all three themes, focus retention, keyboard actions, Settings persistence, footer timing/reduced motion and overflow. Verify an actual packaged webview launch separately.
4. Inspect release architecture, ad-hoc signature and bundle size. Measure the running app and webview memory and verify close/Dock reopen/Quit. Record which notification behavior or platform checks still require manual testing.
5. Write README with prerequisites, commands, macOS artifact path, verification results and limitations. Update this handoff and commit the verified work. Do not claim Windows support.

The toolchain and Cargo dependencies are installed. Browser verification tooling and Tauri CLI are installed locally under target/qa. Run commands from the repository root. Sandbox escalation is required for writes/builds in this session. User authorized project work and Rust dependencies. If the session ends, persisted Git and this file are the recovery point.
