# UI work

Before building or changing the GitHub Pages site, read `DESIGN.md`.

## Desktop development

- Use HARDLINE.md for app requirements and HANDOFF.md for current work. Keep desktop styles in ui/ separate from the Pages preview in docs/.
- Keep queue ownership, persistence and file checks in Rust. Never bypass identity checks on retry or deletion. Keep platform adapters target-gated.
- Check all four themes at 390 and 900 px, light and dark Glass, keyboard focus, reduced motion, long names and readable recovery messages. Use fictional fixtures.
- Run cargo fmt --check, cargo test --locked, cargo clippy --locked --all-targets -- -D warnings and node tests/frontend.cjs. Keep generated output under target/.
- Commit locally on a working branch. Wait for explicit approval before pushing, bumping versions, tagging, publishing or updating Homebrew. Use a distinct app identifier for standalone previews.

## Fictional Liquid Glass screenshots

Use this for the Pages gallery or a promotional screenshot. Never open the installed app, add magnets, edit Application Support or use a real queue for a demo.

1. Use an unlocked macOS 26+ desktop with the macOS 26+ SDK, Swift, Screen Recording access and a primary display at least 900 × 700 points. Confirm its current wallpaper is safe to share. Leave it unchanged. Silence notifications and keep the screen unobstructed during capture.
2. From the repository root run the following commands. Wait for the script to print the output path and exit successfully.

   ```sh
   mkdir -p target &&
     swiftc scripts/capture-glass.swift -o target/capture-glass &&
     target/capture-glass
   ```

3. Inspect `target/glass-preview.png` at full size. Expect the app alone, wallpaper showing through at 60% UI opacity, Sintel at 68%, completed 0 A.D., Atlas of the Pacific with pending size, and Field recordings with a missing-folder error. The only folder should be `/Users/example/Downloads/Torrents`. Reject any personal data, overlays, desktop margins or blank backgrounds.
4. If capture fails, ignore stale output. Check permissions and display size. If the fictional queue check fails, compare the script's snapshot with the current frontend fields and speed formatting. Never fall back to a full desktop screenshot.
5. Only for a requested Pages update, copy the verified PNG to `docs/screenshots/hardline-glass-golden-gate.png`. Check both URLs and alt text in `docs/index.html`, bump both image query strings together and verify theme switching back to Glass. Keep rounded corners in Pages CSS. Never commit the raw wallpaper or add a separate transfer overlay. No app release is needed.

The helper loads the real `ui/index.html` in a transparent WKWebView inside NSGlassEffectView over the primary display's wallpaper layer. It injects a fixed Tauri response before page scripts run. To vary the scene, edit only the fixture in the helper and its matching checks. Progress comes from bytes divided by total, and down/up are in MiB/s. No Rust backend runs.
