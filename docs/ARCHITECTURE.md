# Product architecture and design QA

## Module boundaries

```text
main.cjs
└─ src/main/bootstrap.cjs
   ├─ create-main-window.cjs
   ├─ register-ipc-handlers.cjs
   ├─ app-protocol.cjs
   ├─ stream-proxy.cjs
   ├─ preferences-store.cjs
   └─ capture-service.cjs

preload.cjs ── versioned contextBridge API ── renderer/app.mjs
                                             ├─ modules/playback-controller.mjs
                                             ├─ modules/recording-controller.mjs
                                             ├─ modules/channel-selector.mjs
                                             ├─ modules/capture-library.mjs
                                             └─ modules/formatters.mjs

renderer/styles.css ── styles/{base,broadcast-theme,window-chrome,accessibility,readability}.css
renderer/assets/northsignal-logo.svg ── shared identity for the rail, title strip, and standby badge

src/shared/channels.json ── validated by channel-catalog.cjs ── main + UI
```

- **Main services** take explicit dependencies as arguments, so tests can use fake Electron services and temporary directories.
- **IPC** uses named routes and one trusted-origin guard; the renderer cannot provide arbitrary URLs to the proxy or arbitrary disk paths to capture actions. Version display and proxy user-agent use Electron's package version.
- **Catalog** is versioned data with validation for uniqueness, required display fields, HTTPS playlist URLs, and no URL credentials/custom ports.
- **Preferences** use a normalized schema and atomic write queue. Older data migrates forward; malformed JSON is preserved as a backup before defaults are written.
- **Captures** use exclusive filenames, Windows device-name filtering, binary size limits, serialized WebM writes, realpath-based checks against each item's creation directory, and saved-file metadata. Opening/revealing is restricted to registered PNG/WebM captures; destination changes do not discard still-existing library entries.
- **Renderer modules** isolate HLS source/failover and MediaRecorder lifecycles for focused testing. The app controller coordinates view state, IPC calls, and navigation. CSS is split by base, product theme, desktop chrome, accessibility, and readability concerns.

## Change protocol

1. Add or revise a source in `src/shared/channels.json`; run `npm run check` and catalog tests.
2. Keep new privileged operations behind a dedicated main service and a narrow preload method; do not expose `ipcRenderer`, `fs`, or generic command dispatch.
3. Add regression tests for persistence, file access, URL rewriting, or IPC boundary changes.
4. Update the schema version only with a forward-compatible migration path. Preserve user data and copy corrupt files for recovery.
5. Run syntax checks, offline tests, the design scanner and a packaged build before tagging a release.

## Design QA record

The three requested design references were applied as review criteria, not as permission to discard the established product identity:

- **UI/UX Pro Max**: keep the live monitor dominant; organize the player around its task flow (channel → signal/source → transport → capture); use consistent status, selection, and error states across Live, Captures, and Settings.
- **TypeUI Fundamentals**: use explicit labels for icon-only controls, live status semantics, a skip link, keyboard navigation, destination-heading focus on view changes, visible brass focus indication, reduced-motion support, and minimum 44 px transport hit targets. The desktop rail gear and native-window controls have accessible names and independent focus targets.
- **Avoid AI Design**: preserve the repository's named black-enamel/brass/red design system and asymmetrical instrument-panel geometry. Do not replace it with a default centered hero, generic three-card dashboard, trendy gradient, or unrelated stock icon pack. Automated scanner findings are checked before release; visual review remains necessary because code scanning cannot judge balance, clipping, or optical icon alignment.

### Current verification

- `npm run check` — passed; 28 JavaScript modules and four configured channel records.
- `npm test` — passed; 31 local regression tests cover path/symlink controls, destination-folder history, proxy event races and eviction priority, playback failover, recording re-entry, no IPTV connection required.
- Avoid AI Design scanner — 0 findings across `renderer/index.html` and `renderer/styles/`; palette suppression is scoped to the explicitly chosen SD2 colors in `DESIGN.md`.
- Packaged Electron startup/accessibility tree — passed; version `0.4.2` in the packaged Windows x64 portable build, all four channel tabs, source choices, transport actions, window buttons, and gear exposed with names.
- `npm run build:portable` — passed for Windows x64 version `0.4.2`; ASAR contains both playback controllers, stream proxy, and MPL license.
- Screenshot-backed pixel inspection — attempted, but the desktop capture timed out; layout/clipping judgments remain lower confidence until a human preview at 900×620 and 1440×900.
- `npm audit --omit=dev` — 0 advisories. Full development-tool audit reports 11 moderate and 1 high advisory in the existing electron-builder toolchain; npm's suggested automatic fix downgrades electron-builder to 25.1.0, so that build-tool change was not applied without a compatibility test. Recheck before publishing.
