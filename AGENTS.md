# UI work

Before building or changing the GitHub Pages site, read `DESIGN.md`.

## Desktop development

- Use HARDLINE.md for app requirements and HANDOFF.md for current work. Keep desktop styles in ui/ separate from the Pages preview in docs/.
- Keep queue ownership, persistence and file checks in Rust. Never bypass identity checks on retry or deletion. Keep platform adapters target-gated.
- Check all four themes at 390 and 900 px, light and dark Glass, keyboard focus, reduced motion, long names and readable recovery messages. Use fictional fixtures.
- Run cargo fmt --check, cargo test --locked, cargo clippy --locked --all-targets -- -D warnings and node tests/frontend.cjs. Keep generated output under target/.
- Commit locally on a working branch. Ask before building, bumping versions, tagging releases or changing Homebrew. Push approved code and Pages changes without asking again. Use a distinct app identifier for standalone previews.

## Fictional Liquid Glass screenshots

Use this for the Pages gallery or a promotional screenshot. Never open the installed app, add magnets, edit Application Support or use a real queue for a demo.

1. Use an unlocked macOS 26+ desktop with the macOS 26+ SDK, Swift, Screen Recording access and a primary display at least 900 × 700 points. Exit fullscreen mode before capture so the wallpaper layer is available. Confirm its current wallpaper is safe to share. Leave it unchanged. Silence notifications and keep the screen unobstructed during capture.
2. From the repository root run the following commands. Wait for the script to print the output path and exit successfully.

   ```sh
   mkdir -p target &&
     swiftc scripts/capture-glass.swift -o target/capture-glass &&
     target/capture-glass
   ```

3. Inspect `target/glass-preview.png` at full size. Verify the app-only crop, wallpaper visible through the glass, fictional data, and no personal data or desktop margins. Confirm the queue and folder match `tests/frontend.cjs`. Fixture details and capture validation live in `scripts/capture-glass.swift`.
4. If capture fails, ignore stale output. Check permissions and display size. If the fictional queue check fails, compare the script's snapshot with the current frontend fields and speed formatting. Never fall back to a full desktop screenshot.
5. For a requested Pages update, copy the verified PNG to `docs/screenshots/hardline-glass-golden-gate.png`. Update the screenshot link and image source together in `docs/index.html`, including descriptive alt text, and increment the `v=` cache value on both URLs. The theme screenshots in `docs/site.js` also need a new cache value when their image files change. Verify the deployed page and images after the Pages workflow succeeds. Keep rounded corners in Pages CSS. Never commit the raw wallpaper or add a separate transfer overlay. No app release is needed.

The helper loads the real `ui/index.html` in a transparent WKWebView inside NSGlassEffectView as a borderless window over the actual desktop. It captures that app-sized rectangle directly, so it does not depend on a separately enumerated wallpaper window or save a wallpaper copy. It injects a fixed Tauri response before page scripts run. To vary the scene, edit only the fixture in the helper and its matching checks. Progress comes from bytes divided by total, and down/up are in MiB/s. No Rust backend runs.
