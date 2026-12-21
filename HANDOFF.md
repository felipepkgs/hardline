# Hardline handoff

## Resume here

Read [HARDLINE.md](HARDLINE.md) for app requirements and [AGENTS.md](AGENTS.md) for desktop and screenshot workflows. Start with `git status -sb` and `git log -4 --oneline`. Keep build and capture output under `target/`.

## Current state

- The app has four themes. Liquid Glass is the default with adjustable opacity. Finch uses regular Electrolize, gray controls, dotted separators, colored transfer states and outline icons.
- The Liquid Glass icons and the approved screenshot are merged on main. The Pages gallery uses the screenshot with the fictional Northern Skies queue.
- On this working branch, the capture helper layers the wallpaper behind the preview. The Swift helper, browser checks and historical HTML prototype use `tests/fixtures/demo-queue.js`. Follow [AGENTS.md](AGENTS.md) for capture and inspection.
- The macOS app is the supported target. Windows runtime behavior still needs verification on Windows.

## Release status

Main records app version 0.1.7. The release workflow triggered by the Liquid Glass merge was cancelled. Keep this iteration local and wait for explicit approval before building the app, merging release-triggering changes or updating Homebrew. Choose the next changes with Felipe in the next iteration.
