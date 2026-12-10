# North Signal — interface contract

## Product direction

Treat the app as a modern public-broadcast receiving desk with the graphic language of an industrial signal room and a worker-poster print shop. It should feel made of black enamel, brass calibration marks, and red on-air lamps—not a generic video dashboard. Keep the layout compact and operational; use poster-like geometry only in the channel selector, signal monitor, and brand seal. Red is reserved for live/record states and a few structural marks; brass carries active selection and the controls. Preserve a quiet black picture well so broadcast content stays dominant.

## Shared tokens

- Canvas: `#11100E`; raised work surfaces: `#191612` and `#211C16`; black display well: `#080706`.
- Primary text: warm ivory `#F0E6D1`; secondary text: `#B4A58A`; quiet labels: `#9A8A6D`.
- Enamel rail: `#0A0908`; panel edge: `#51452F`; brass edge/highlight: `#C6A253` / `#E1BC62`.
- Signal red: `#C9362C`; red-brown backing: `#351C18`. Red marks live/record and the vertical rail; brass marks selection and instrument trim.
- Type: Bahnschrift for industrial display labels, Microsoft JhengHei UI / Noto Sans TC fallbacks for Traditional Chinese; Cascadia Mono for values and timestamps.
- Readability: keep navigation, channel names, source labels, and transport controls at 11–14px or larger; reserve smaller mono text for non-interactive technical annotations only.
- Shape: low radii, clipped/asymmetric panel corners, double-line monitor frame, and thin calibrated borders. Avoid generic pill-shaped cards.
- Motion: 140–200 ms state feedback; retain `prefers-reduced-motion`. Keyboard focus uses a high-contrast brass outline.

## View structure

- **Live**: four-channel selector, black monitor well, playback transport, and source inspector. Preserve space for the video; decorate the bezel rather than the picture.
- **Captures**: searchable screenshot/recording shelf with open and reveal actions. Use the same enamel surfaces and brass/red image treatments.
- **Settings**: storage and playback controls in dark framed panels, with readable paths and secondary explanatory copy.

All views share the same rail, topbar, tokens, statuses, and focus treatment. On narrow windows, the rail collapses to icon-first navigation and the inspector moves below the monitor. Do not use color as the sole status cue; retain text labels and accessible control names.

## Desktop window chrome

The Electron window is frameless: the integrated top strip acts as the draggable titlebar and carries custom minimize, maximize/restore, and close controls at the upper-right. Keep the controls operable, keyboard-focusable, and visually distinct; close hover uses signal red. System preferences are reached from a standalone gear button at the lower-left of the navigation rail.

## Signature detail

The canonical logo is a five-point signal star: a clean red silhouette crossed by a brass pulse trace, with a narrow dark keyline to keep the trace legible over red. Use the single transparent SVG at `renderer/assets/northsignal-logo.svg` in the rail seal, integrated title strip and standby badge; do not add a second floating star or a glow. The monitor standby field uses restrained radial print rays and a double calibration frame, evoking a printed broadcast poster without obscuring the eventual video.
