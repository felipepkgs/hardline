# Animation plans

| # | Title | Severity | Status |
|---|---|---|---|
| 001 | Smooth progress updates | LOW | Implemented; native fill motion unverified |
| 002 | Animate toast entry and dismissal | LOW | Done |

## Execution order

1. **001 — Smooth progress updates** adds the shared ease-out token used by plan 002.
2. **002 — Animate toast entry and dismissal** uses that token for its transition states.

Plan 001's CSS rule and reduced-motion rule are covered by the frontend suite. Chromium reports `0s` for the native progress pseudo-element's computed transition, so confirm the fill animation in Tauri before calling that plan fully verified. Plan 002's complete lifecycle is covered by the frontend suite.
