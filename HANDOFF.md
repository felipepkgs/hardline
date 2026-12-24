# Hardline handoff

## Resume here

Read [HARDLINE.md](HARDLINE.md) for app requirements and [AGENTS.md](AGENTS.md) for desktop and screenshot workflows. Start with `git status -sb` and `git log -4 --oneline`. Keep build and capture output under `target/`.

## Current state

- The app has four themes. Liquid Glass is the default with adjustable opacity. Finch uses regular Electrolize, gray controls, dotted separators, colored transfer states and outline icons.
- The Liquid Glass icons and the approved screenshot are merged on main. The Pages gallery uses the screenshot with the fictional Northern Skies queue.
- The capture helper layers the wallpaper behind the preview. The Swift helper, browser checks and historical HTML prototype use `tests/fixtures/demo-queue.js`. Follow [AGENTS.md](AGENTS.md) for capture and inspection.
- The macOS app is the supported target. Windows runtime behavior still needs verification on Windows.

## Queue and delivery branch

- Active downloads default to three. Seeding, checks and metadata resolution are separate. Free space is checked before file reservation. Reconnected folders go through ownership checks again.
- Use Cmd/Ctrl+F to filter, arrows to select a row, Space to pause/resume and Enter for actions. Active rates replace footer hints.
- v0.1.8 is published. The public tap was updated manually. Configure HOMEBREW_TAP_TOKEN for future automatic tap updates. This branch switches releases to manual dispatch on main. Wait for explicit release approval.
