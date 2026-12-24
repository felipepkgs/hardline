# UI work

Before building or changing the GitHub Pages site, read `DESIGN.md` if present.

## Desktop development

- Use HARDLINE.md for app requirements and HANDOFF.md for current work. Keep desktop styles in ui/ separate from the Pages preview in docs/.
- Keep queue ownership, persistence and file checks in Rust. Never bypass identity checks on retry or deletion. Keep platform adapters target-gated.
- Check all four themes at 390 and 900 px, light and dark Glass, keyboard focus, reduced motion, long names and readable recovery messages. Use fictional fixtures.
- Include links to full-resolution screenshots when delivering UI features. Use fictional data, keep review captures under target/ and distinguish browser previews from native captures.
- Run cargo fmt --check, cargo test --locked, cargo clippy --locked --all-targets -- -D warnings and node tests/frontend.cjs. Keep generated output under target/.
- Commit locally on a working branch. Ask before building the app, bumping versions, tagging releases or changing Homebrew. Push approved Pages changes without asking again. Run the manual Release workflow on main only with explicit release approval. Use a distinct app identifier for standalone previews.

## Fictional Liquid Glass screenshots

Use this for the Pages gallery or a promotional screenshot. Never open the installed app, add magnets, edit Application Support or use a real queue for a demo.

1. Use an unlocked macOS 26+ desktop with the macOS 26+ SDK, Swift, Screen Recording access and a primary display at least 900 × 700 points. Exit fullscreen mode before capture so the wallpaper layer is available. Confirm its current wallpaper is safe to share. Leave it unchanged. Silence notifications and keep the screen unobstructed during capture.
2. From the repository root run the following commands. Wait for the script to print the output path and exit successfully.

   ```sh
   mkdir -p target &&
     swiftc scripts/capture-glass.swift -o target/capture-glass &&
     target/capture-glass
   ```

3. Inspect `target/glass-preview.png` at full size. Verify the app-only crop, wallpaper visible through the glass, fictional data, and no personal data or desktop margins. The shared fixture in `tests/fixtures/demo-queue.js` starts with Northern Skies. Check that Northern Skies shows 68% and 8.6 MiB/s and Birdsong shows 34% and 3.2 MiB/s.
4. If capture fails, ignore stale output. Check Screen Recording access and display size. If macOS still does not expose a wallpaper window after exiting fullscreen, run `target/capture-glass "/path/to/approved-wallpaper.png"` with the intended wallpaper image. If the queue check fails, compare the fixture with the frontend fields, speed formatting and icon assets. Never fall back to a full desktop screenshot.
5. For a requested Pages update, replace the image referenced by the gallery in `docs/screenshots/` and check its alt text. Keep the Glass link and image source in `docs/index.html` identical. Pages replaces `?v=gallery` with the commit SHA for the script and Glass image. The carousel inherits that version for every screenshot. Avoid pushing to main while the release workflow is preparing its version commit. Verify the deployed page and images after the Pages workflow succeeds. Keep rounded corners in Pages CSS. Never commit the raw wallpaper or add a separate transfer overlay. No app release is needed.

The helper places the primary display's wallpaper in a separate window behind the transparent Glass preview. Other applications can stay open behind it. It captures only the app rectangle and removes the temporary wallpaper copy. The helper loads `ui/index.html` with a fictional Tauri snapshot. Update the queue in the shared fixture so the native capture, frontend tests and HTML prototype stay in sync. No Rust backend runs.
