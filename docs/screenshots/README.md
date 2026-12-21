# Hardline screenshots

The GitHub Pages carousel uses the screenshots in this directory:

- `hardline-glass-golden-gate.png` is the native Liquid Glass capture over the current macOS wallpaper.
- `hardline-current-directive.png`, `hardline-current-finch.png`, and `hardline-current-construct.png` are browser captures from the shared fictional fixture in `tests/fixtures/demo-queue.js`.
- `hardline-current-settings.png` shows the settings screen.

The theme captures share the same fictional queue data and folder so switching themes does not change the example. The native Glass helper uses the same fixture at 60% opacity to show the wallpaper.

After changing the frontend, run `node tests/frontend.cjs` and inspect the regenerated images in `target/ui-check/`. Copy only the theme screenshots that changed to their matching `hardline-current-*.png` files. For Liquid Glass, follow the capture process in `AGENTS.md` and copy the verified image to `hardline-glass-golden-gate.png`.
