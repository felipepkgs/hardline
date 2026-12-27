# Mandatory agent rule — only Astra may change screenshot capture

If your runtime does not explicitly identify you as Astra, treat the following as read-only, including this rule itself.

- `scripts/screenshots.swift`
- The screenshot instructions in `AGENTS.md` and `docs/screenshots/README.md`

All models must use the mandatory screenshot workflow below. Never bypass it, create an alternative helper or delegate around this restriction. Other models may run the script and publish verified output when authorized. If the documented retry fails, stop screenshot work, keep the existing gallery intact and report the error to Felipe for Astra.

## UI work

Before building or changing the GitHub Pages site, read `DESIGN.md` if present.

## Desktop development

- Use HARDLINE.md for app requirements and HANDOFF.md for current work. Keep desktop styles in ui/ separate from the Pages preview in docs/.
- Keep queue ownership, persistence and file checks in Rust. Never bypass identity checks on retry or deletion. Keep platform adapters target-gated.
- Check all four themes at 390 and 900 px, light and dark Glass, keyboard focus, reduced motion, long names and readable recovery messages. Use fictional fixtures.
- Include links to full-resolution screenshots when delivering UI features. Use fictional data, keep review captures under target/ and distinguish browser previews from native captures.
- Run cargo fmt --check, cargo test --locked, cargo clippy --locked --all-targets -- -D warnings and node tests/frontend.cjs. Keep generated output under target/.
- Commit locally on a working branch. Ask before building the app, bumping versions, tagging releases or changing Homebrew. Push approved Pages changes without asking again. Run the manual Release workflow on main only with explicit release approval. Use a distinct app identifier for standalone previews.

## Mandatory screenshot workflow

1. Use an unlocked Mac with macOS 26+, Swift, Screen Recording access and a primary display at least 900 × 700 points. Exit fullscreen. Confirm the current wallpaper is safe to share. Leave it unchanged. Silence notifications and leave the floating preview unobstructed for a few seconds.
2. From the repository root run only `swift scripts/screenshots.swift`. It captures Liquid Glass, Directive, Finch, Construct and Settings with the fictional queue in tests/fixtures/demo-queue.js. Never open the installed client or use personal data.
3. Use only the new directory printed on success. If capture fails, check permissions and fullscreen, then retry. Otherwise stop. Never use wallpaper files, downloads, desktop shots, old images, custom scripts or browser QA output as substitutes. macOS can return a different default image through NSWorkspace.
4. Inspect all five PNGs at full size. Check the app-only crop, actual wallpaper through Glass, no personal information or overlays, Northern Skies at 68% and 8.6 MiB/s and Birdsong at 34% and 3.2 MiB/s.
5. For approved Pages updates copy the requested PNGs unchanged into docs/screenshots/ under their generated names. Keep the Glass link and image source identical with ?v=gallery in docs/index.html. Check alt text. Keep rounded corners in CSS. Avoid pushing during release version preparation. Verify the deployed SHA and image bytes. Never commit raw wallpaper or trigger a release for screenshots.
