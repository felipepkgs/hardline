# 002 — Animate toast entry and dismissal

- **Status**: DONE
- **Commit**: f6698e0
- **Severity**: LOW
- **Category**: Missed opportunities
- **Estimated scope**: 2 files, small

## Problem

The toast appears and disappears by toggling `hidden`, so it has no visual entry or exit and cannot communicate its relationship to the screen edge.

`ui/app.js:17-23` currently shows the banner immediately and hides it after eight seconds:

```js
function toast(message) {
  const banner = $("#message");
  banner.textContent = message;
  banner.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => banner.hidden = true, 8000);
}
```

`ui/style.css:277-290` styles the banner but has no transition:

```css
#message {
  position: fixed;
  bottom: 16px;
  left: 4vw;
  right: 4vw;
  margin: auto;
  width: fit-content;
  max-width: min(650px,92vw);
  background: var(--ink);
  color: var(--paper);
  padding: 10px 16px;
  border-radius: var(--radius);
  overflow-wrap: anywhere;
}
```

## Target

Keep the existing eight-second visible duration and alert semantics. Show with an `180ms` opacity plus `translateY(8px)` to `translateY(0)` transition using `cubic-bezier(0.23, 1, 0.32, 1)`. Dismiss with a faster `120ms` opacity and `translateY(4px)` exit. Keep `hidden` for the fully dismissed state only; do not try to transition `display`.

Use CSS transitions, so a new toast during dismissal reverses smoothly from the current visual position. Repeated calls while already visible update the message and restart the existing eight-second timer without replaying the entrance. A toast arriving during exit cancels pending dismissal and restores the visible state. In reduced-motion mode, remove translation and keep the brief `120ms` opacity fade.

## Repo conventions to follow

- Toast state is owned by the existing `toast()` helper in `ui/app.js`.
- Desktop styles live in `ui/style.css`; no animation library is used.
- The existing button press uses a 120ms transition in `ui/style.css:17` and is gated by reduced motion at `ui/style.css:301`.
- Frontend behavior is validated by `node tests/frontend.cjs`, which already exercises toast display at `tests/frontend.cjs:218-219` and other toast paths at `260-273`.

## Steps

1. Add `messageExitTimer` to the existing timer declarations in `ui/app.js`.
2. Update `toast()` to clear both timers, set the text, and leave an already-visible toast in its current visible state. For a previously hidden toast, clear stale classes, set `hidden = false`, and add the visible class in a single `requestAnimationFrame` so the initial opacity/translation state can transition. Do not add a repeating animation loop.
3. After the current 8000ms visible timer, switch from visible to exiting. Hide the element when its opacity transition ends; filter `transitionend` to `opacity`. Add a `160ms` timeout fallback and guard both completion paths so an old exit cannot hide a newer toast. Clear the fallback when it fires.
4. In `ui/style.css`, give `#message` the initial opacity/translation state, add a visible state (`opacity: 1`, `translateY(0)`, `180ms var(--ease-out)`), and an exiting state (`opacity: 0`, `translateY(4px)`, `120ms var(--ease-out)`). Keep the existing placement, colors, padding, and radius unchanged.
5. Add `@media (prefers-reduced-motion: reduce)` rules that remove translation and keep a `120ms var(--ease-out)` opacity transition.
6. Extend `tests/frontend.cjs` to verify entrance state, the eight-second timer, exit completion, repeated visible toast updates, cancellation/reversal when a new toast arrives during exit, and reduced-motion behavior.

## Boundaries

- Do not change toast copy, the eight-second visible duration, `role="alert"`, placement, or styling beyond transition states.
- Do not add a dependency or animate content/layout properties.
- Keep timeout and transition completion safe when multiple messages arrive quickly; an earlier dismissal must never hide a newer message.
- If current code differs from the cited excerpts, stop and report the drift before improvising.

## Verification

- **Mechanical**: run `node tests/frontend.cjs`; expect existing duplicate/error toast flows and the new lifecycle assertions to pass.
- **Feel check**: trigger a toast, then let it dismiss. It should rise slightly as it enters and settle; its exit should be quicker. Trigger another toast during the exit and confirm it reverses from its current position without flashing or disappearing. Inspect at 10% playback to verify the `180ms` entrance and `120ms` exit.
- With `prefers-reduced-motion: reduce`, confirm the banner fades without moving and remains understandable to assistive technology.
- **Done when**: the toast has responsive, interruptible entry/exit, maintains its 8-second hold, and rapid updates cannot be hidden by a stale timeout.
