# Developing massha-card

Use Node.js 24 or newer and npm. From the repository root, run `npm ci`, then `npm run build`. The production output is a single ES module, `dist/massha-card.js`. The preview and screenshot tools serve this **built bundle**; they do not compile a separate version of the card. Only browser-based tools need a local Chrome, Edge or Chromium executable. Set `CHROME_PATH` if it is not in a standard location.

## Everyday commands

| Command | Purpose |
| --- | --- |
| `npm run build` / `npm run dev` | Build for production / watch and rebuild the development bundle with a source map |
| `npm run typecheck` | Strict TypeScript checks, no emitted files |
| `npm test` | Run the Node unit and integration tests, including tests for the mock preview |
| `npm run check:colors` | Check `src/` and the built bundle for fixed colors |
| `npm run check:private` | Check tracked files for private data before a release; see [Releasing](RELEASING.md#privacy-check) |
| `npm run preview` | Build and start the offline, fixture-backed preview |
| `npm run i18n:check` | Validate locale keys, plural categories, placeholders and whitespace; see [Translating](TRANSLATING.md) |
| `npm run screenshot -- --help` | Capture one or more views, sizes and themes from the local preview |
| `npm run screenshots:readme` | Regenerate just the seven checked-in PNGs in `docs/images/` |
| `npm run check:browser` | Run the real-browser layout, sizing and player checks |

## Preview without Home Assistant

Open <http://127.0.0.1:5173/dev/preview.html>. The controls switch the language, theme, view and dimensions; the call log shows what the card asks of `dev/mock-hass.js`. The mock simulates state changes and HA service responses using invented players, media and covers. No Home Assistant instance or token is needed. To keep the server running while editing, run `npm run dev` and `node dev/server.mjs` in separate terminals.

Pick a scenario from the preview toolbar or add `?scenario=…` to the URL. Scenarios are parameter presets (`dev/scenarios.js`): explicit URL parameters win. For example, `?scenario=radio&mine=1&query=jazz` shows a station search and `?scenario=player&queue=full&lang=en` opens the player with an itemized queue.

| Scenario | State |
| --- | --- |
| `discover`, `favorites`, `radio`, `audiobooks` | Browsable synthetic catalog with illustrated shelves |
| `search`, `search-scrolled`, `search-filter`, `search-recent`, `search-missing` | Grouped results, sticky controls, filtered results, recent terms, library-only no hits |
| `album` | Library detail for the fixture album `library://album/21` |
| `folders`, `folder`, `folders-missing` | Sources in the optional Folders view, an open folder, and the hint on a Home Assistant without the browse tree |
| `speakers`, `speakers-group`, `speakers-group-player` | Speaker panel, joined speakers, selected group player |
| `player`, `player-queue`, `player-speakers` | Full-card player, phone queue toggle, speakers over the player |
| `more` | Additional navigation entries on phones |
| `bars`, `mini`, `queue` | Isolated controls in the component gallery |

### Parameters

- **Card:** `tab=discover|search|library|favorites|radio|audiobooks|folders|now_playing`, `nav=<view>` (switch after startup), `config=<URL-encoded JSON>`, `layout=auto|phone|wide`, `lang=<HA language code>`, `width=<card px>`, `height=<CSS length>`, `root=<root font px>`. `shot=1` hides tools and logs.
- **Theme:** `theme=light|dark` approximates the corresponding default HA theme. `mocha` and `latte` simulate Catppuccin. `flat-light` and `flat-dark` exercise themes whose secondary background equals the card background and whose divider is weak.
- **Containers:** `view=sections|masonry|panel` includes a simulated HA toolbar. In sections, `span=1..4` sets the column span and `rows=<n>` sets fixed grid rows. Without `view`, `height=calc(100vh - 16px)` fills a screenshot stage without dashboard chrome.
- **Search/library:** `search=<term>`, `filter=<result group>`, `library=1`, `recent=<comma-separated terms>`, `more=1`, `open=<album/playlist/artist URI>`, `folder=<name>/<name>` (levels to open with `tab=folders`), `show=library&filter=<media type>`, `scroll=<px>`. `cover=loading|lan` holds images open or exercises unavailable HTTP thumbnails.
- **Shelves:** `data=fixtures|demo|empty|loading|error|failall|noradio`. The default without a preset is `fixtures`. `error` fails selected reads, `failall` all catalog reads and `loading` leaves catalog requests pending. `mine=1` adds library stations; `query=<text>` searches in the radio view. `media=radio,audiobooks|none` overrides the navigation availability probe. To replay your own **sanitized** catalog offline, put an untracked `preview-catalog.json` in `dist/` and use `data=snapshot`. Its `library` keys are `<type>:<order>:fav|all` (arrays), its `search` keys `<lowercase query>:<comma-separated types>` (grouped results). Use only publishable synthetic data for screenshots.
- **Player and panels:** `player=<media_player entity>|none`, `join=<leader>,<member>,…`, `queue=basic|full|jump` (summary, list, list with jump support; the mock is Home Assistant 2026.11, 2026.12 or 2027.1, and only the last one lists folders), `panel=speakers|fullscreen|fullscreen-queue|more`, `then=speakers`.

The [component gallery](http://127.0.0.1:5173/dev/components.html) shows rows, sliders, hints and menus. `menu=1` opens the menu; `hint=<text>&level=info|warning|error` shows a notification. In `scenario=bars|mini`, use `names=long` and `volume=open` (narrow bar). In `scenario=queue`, choose `queue`, `player`, `expanded=1`, `focus=<one-based row>`, `long=<item count>`, `scroll`, `width` and `height`. Reset, next and append are simulated locally. Gallery pages also support `theme`, `lang` and `shot=1`. All Home Assistant language codes work in the preview and `npm run screenshot -- --lang <code>`; for RTL try `ar`, `fa`, `he` or `ur`. The layout browser check exercises RTL navigation, scrolling, sliders, queue and speaker controls.

## Screenshots and real-browser checks

Build once first. The screenshot tool uses the Chrome DevTools Protocol directly, not a browser automation dependency. It writes ad-hoc captures to git-ignored `screenshots/`, never to the documentation by default.

```sh
npm run screenshot -- --scenario album --sizes 1024x768,390x844 --themes light,dark --lang en --card-width full --height fill --stable 1
npm run screenshot -- --scenario queue --sizes 340x900 --query "queue=jump&long=500&scroll=12000"
npm run screenshot -- --page components --query "menu=1" --themes flat-dark
npm run screenshots:readme
npm run check:browser -- --scenario size --shots
```

`--stable 1` fixes playback time, requests reduced motion and uses deterministic raster settings. The README recipe uses that mode, English, scale 1, the HA default light/dark palettes, full panel height and `queue=full`. It losslessly recompresses the PNGs. Different browser versions, installed fonts and operating systems can render different pixels.

`check:browser` is separate from `npm test` and exits nonzero on any failed expectation or page error. Use `--scenario layout,size,player` or a subset. `layout` measures mode thresholds/hysteresis, view retention, widths, fill and frame-by-frame navigation/player-bar stillness. `size` measures sections, fixed rows, masonry, panel views, shrinking viewports, shelf scrollbars and home-link truncation **with native scrollbars enabled**. It prints a height table and can save the corresponding screenshots (`--shots`). `player` checks touch, focus, keyboard, mouse, overlay geometry (including short and landscape panels) and responsive bar measurements at five widths. JSON reports default to `screenshots/checks/`; `--out <dir>` changes that destination.

## Tests and fixtures

Tests use Node's test runner with native TypeScript type stripping. `test/helpers/dom.ts` registers happy-dom **before** imports of Lit components and provides a render-settling helper. `test/helpers/fixtures.ts` loads invented HA/MA responses and creates a fake `hass`; `test/helpers/panel-setup.ts` mounts panel elements with a real `MaApi` backed by that fake. Suites can also be run directly, e.g. `node --test test/player-bar/layout.test.ts`. Compare DOM identity with `assertSame` from `test/components/same.ts`, not `assert.equal` or `deepEqual`: a recursive happy-dom diagnostic can exhaust memory.

Regenerate the checked-in data from the repository root:

```sh
node test/fixtures/build.mjs                      # shared HA states, registry, library, queue, browse and search
node test/discover/fixtures/build.mjs             # shelf-specific test data
npm run check:browser -- --scenario player --update-measurements
```

The last command measures the gallery’s wide player bar at five widths and writes a fresh `test/player-bar/fixtures/measurements.json`, even if it is missing. Run `node --test test/player-bar/layout.test.ts` afterward to check the drop order and overflow. A normal browser check compares behavior to the tracked fixture without writing it. Inspect the diff after regeneration; never substitute a dump from a real instance.

## Color rule

No fixed color values in `src/` or the shipped bundle. Use HA theme variables, fallbacks to other theme variables, `transparent`, `currentColor`, `inherit`, and `color-mix()` of theme colors. Keep fixed preview palettes in `dev/`. Run `npm run build && npm run check:colors` to check the release artifact; `node tools/contrast-report.ts` prints contrast ratios for each simulated theme. The public options and architecture are documented in the [README](../README.md) and [Architecture](ARCHITECTURE.md).
