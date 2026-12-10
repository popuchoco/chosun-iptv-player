# North Signal — interface contract

## Product direction

Treat the app like a small broadcast receiving desk, not a long streaming-site page. Keep the **live monitor** as the home view and move saved captures and configuration to separate in-window views. A dark evergreen instrument rail frames a cool, paper-grey work surface; the actual picture stays in a quiet black monitor well. Reserve signal amber for connection/selection and vermilion for recording. The signature detail is the narrow broadcast-meter line above the live transport, not extra dashboard decoration.

## Shared tokens

- App canvas: `#E9EEEA`; elevated surface: `#F7F9F6`; ink: `#182622`; secondary ink: `#56645E`.
- Navigation: `#182723`; active navigation: `#DCE8DE`; signal teal: `#286B5D`.
- Signal amber: `#BD9348`; record vermilion: `#C74C3B`; monitor black: `#080C0B`.
- Type: system UI stack first (`Microsoft JhengHei UI`, `Noto Sans TC`, `Segoe UI`); tabular digits for clocks and durations.
- Rhythm: 4/8 px increments; 8–12 px compact control radii; 18 px card radius only for major surfaces.
- Motion: state feedback only, 140–200 ms; honor `prefers-reduced-motion`.

## View structure

- **Live**: frequency/channel choices, large picture area, transport, source/failover inspector. Fits the app window without page-level scrolling at the default size.
- **Captures**: searchable screenshot/recording shelf with open and reveal actions.
- **Settings**: two-column storage and source controls; native directory chooser paths are shown in full.

All views share the same rail, header, tokens, status language, and focus treatment. On narrow windows, the rail collapses to icon-first navigation and the inspector moves below the monitor.
