# Motion system

The shell's header, pull-out menu and loading transition. The **Branding** tool in the app demonstrates each pattern and lets you tune it without affecting the app.

Approved values live in [`motion/motion-tokens.json`](motion/motion-tokens.json), mirrored by `src/motion/tokens.ts` (a test keeps them identical). [`motion/motion-reference.html`](motion/motion-reference.html) is the offline reference they came from. Change defaults only deliberately, in both files.

## Pieces

| Pattern        | What it does                                        | Code (`src/motion/`)                              |
| -------------- | --------------------------------------------------- | ------------------------------------------------- |
| GlassMorph     | the menu button grows into a glass panel            | `GlassMenu.tsx`, `menuGeometry.ts`                |
| GesturePull    | finger drives the width; spring on tap and release  | `menuMotion.ts`, `useMenuGesture.ts`, `spring.ts` |
| HoloWash       | per-row flicker of opacity and blur                 | `holo.ts`, `HoloRows.tsx`                         |
| GlyphBlink     | per-character visibility blips                      | `holo.ts`, `HoloRows.tsx`                         |
| ContentEcho    | two expanding afterimages of the chosen row         | `echo.ts`                                         |
| BlurThrough    | old workspace blurs while the next loads            | `BlurThrough.tsx`, `blur.ts`                      |
| DualRingLoader | activity ring, plus a progress ring when measurable | `DualRingLoader.tsx`, `LoadingPanel.tsx`          |

`src/shell/MotionShell.tsx` assembles them. The app renders it with the tool registry; the Branding playground renders the same component with simulated tools.

Animations are functions of time driven by `clock.ts`, which only requests frames while something is moving. That is also what lets Branding pause, slow down and scrub them.

## Navigation contract

`src/shell/navigation.ts` holds the state, separate from how it looks: `idle → pending → loading → resolving → idle`, plus `error` and `canceled`.

- Loading starts immediately. The previous workspace stays mounted (state and scroll intact) and inert.
- Nothing is shown unless the load takes longer than 120 ms. Cached tools switch at once.
- Cancel, Escape and browser Back abandon the load. A late or superseded result is cached but never shown.
- A pending navigation takes exactly one history entry (`history.ts`).
- After a second failure of the same tool, "Reload app" is offered, because browsers may cache a failed module import.
- Percentages appear only when a loader calls `onProgress`. A plain `import()` can't, so real tools show the spinner alone.

## Reduced motion

On if **Settings → Reduced motion** is on or the system asks for it, and both apply live. Wash, blips, echo, spinner rotation, spring and blur transitions are removed. Dragging the menu still follows the finger. A Branding preview can force it on, never off.

## Deviations from the reference

- Text is split with `Intl.Segmenter` (graphemes), so joined emoji stay whole.
- Release keeps the app's earlier thresholds (40% to open, 60% to stay open, 0.5 px/ms flick).
- The glass keeps its height while retracting and snaps back to the button at the end.
- The header sits above the scrolling area instead of using `position: sticky`. It looks the same.
- On desktop with the sidebar collapsed, the menu button opens the same menu as on mobile; **Pin sidebar** inside it brings the sidebar back.
- No scrim: tapping outside the menu closes it without dimming the page.
- The header has a trailing actions slot, but no tool can fill it yet.
- The light/dark switch exists only in Branding previews; the app follows the system theme.

## What has been checked

Unit tests cover the tokens, effect math, menu behaviour, navigation races, history handling and stored-value validation.

Scripted manual checks ran against the production build in headless Chromium 159 on Windows 11:

| Viewport            | Checked                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| iPhone 15 emulation | tap, edge swipe, hold, reverse, touch cancel, echo, slow load, Escape, Back, failure and retry, deep link |
| iPhone 15 emulation | reduced motion (including mid-animation), dark theme, Photo Collage file input and slider                 |
| 320 px wide         | long title truncates                                                                                      |
| 1280 × 860 desktop  | pinned and collapsed sidebar, all Branding entries, playground                                            |

Frame intervals during menu open, echo and loading were 16.7 ms median and 16.8 ms at the 95th percentile. Headless desktop numbers say little about phones.

**Not checked:** physical iOS or Android devices, Safari, Firefox, screen readers, browser zoom.
