# 001 — Smooth progress updates

- **Status**: IMPLEMENTED — native fill motion unverified
- **Commit**: f6698e0
- **Severity**: LOW
- **Category**: Missed opportunities
- **Estimated scope**: 2 files, small

## Problem

The queue refreshes snapshots once per second, but the progress bar jumps directly to each new value. This makes active transfers feel less continuous even though the existing queue and labels already communicate state clearly.

`ui/app.js:223` updates the native progress value:

```js
if (t.total) bar.value = percent; else bar.removeAttribute("value");
```

`ui/style.css:200` currently leaves native progress styling to the platform:

```css
progress { display: block; flex: 1; min-width: 32px; width: auto; height: 3px }
```

## Target

Add a short, retargetable transition to the progress fill only. Use the strong ease-out curve from the animation guidance, `cubic-bezier(0.23, 1, 0.32, 1)`, with a duration of `180ms`. Preserve the existing native progress element, dimensions, status colors, and one-second snapshot cadence. Do not animate the track container or label.

```css
/* target: the platform-specific fill pseudo-element(s) */
transition: width 180ms cubic-bezier(0.23, 1, 0.32, 1);

@media (prefers-reduced-motion: reduce) {
  /* fill updates immediately */
  transition: none;
}
```

Keep the existing theme-specific fill colors intact. Include the WebKit pseudo-element used by both WKWebView and Chromium, and any equivalent supported by the test browser. Confirm the real Tauri WebView still paints the native progress track and colors correctly.

## Repo conventions to follow

- Desktop styles live in `ui/style.css`; the DOM update stays in `ui/app.js`.
- The existing button press uses a 120ms transition in `ui/style.css:17` and is gated by reduced motion at `ui/style.css:301`.
- Theme-specific progress fill colors are defined at `ui/style.css:80-83`; preserve them.
- Frontend behavior is validated by `node tests/frontend.cjs`.

## Steps

1. Add one shared `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` token beside the existing motion token in `body` in `ui/style.css`.
2. Add a `180ms var(--ease-out)` width transition to the native progress fill pseudo-element in `ui/style.css`. Keep the transition limited to fill width and leave every current status/theme color rule unchanged.
3. Under `@media (prefers-reduced-motion: reduce)`, disable that width transition so progress values update immediately.
4. Extend `tests/frontend.cjs` to verify the fill transition is present with normal motion and disabled with reduced motion, using the existing browser harness.

## Boundaries

- Do not change transfer polling, progress math, markup, queue ordering, or any status colors.
- Do not add dependencies or animate the row, track container, or label.
- If native fill pseudo-elements do not expose the transition in the current Tauri WebView, stop and report that platform limitation rather than changing the progress control or adding a wrapper.
- If current code differs from the cited excerpts, stop and report the drift before improvising.

## Verification

- **Mechanical**: run `node tests/frontend.cjs`; expect all existing viewport, theme, accessibility, and fixture checks to pass, plus assertions for the transition and reduced-motion behavior.
- **Feel check**: run the desktop UI with a transfer whose progress changes. Confirm the fill catches up smoothly between snapshots, changes direction/colors only when the existing state does, and never shifts the label or row. Inspect the animation at 10% playback; it should move as a single short fill transition and retarget cleanly when another snapshot arrives.
- With `prefers-reduced-motion: reduce`, confirm the fill jumps immediately while its existing color still communicates status.
- **Done when**: active fill changes are visibly smoother in the native WebView, status colors and layout are unchanged, and both motion preference cases pass.
