# Architecture

`custom:massha-card` is one Lit element with one Home Assistant connection. The production build bundles the TypeScript sources and Lit into a single ES module, `dist/massha-card.js`. The mock frontend and developer tools are not shipped in the bundle.

## Follow a search result to a speaker

1. Home Assistant calls `setConfig` and supplies `hass` to `massha-card`. `src/config.ts` validates card fields, normalizes legacy values and keeps dashboard-owned options. `src/core/players.ts` discovers speakers from the frontend registries and state, chooses an initial player and resolves the Music Assistant config entry. The card owns the selection and navigation state.
2. The card creates one `MaApi` and a stable `CardContext`. Views receive Lit properties (`hass`, `config`, `playerId`, `api`, `ctx`, `params`; see `src/types.ts`) rather than looking up their parent. `ctx.selectPlayer`, `ctx.openTab` and `ctx.notify` are the callbacks for shared UI state.
3. Search asks `MaApi` for results. `src/api/service-data.ts` builds the **flat** service data for search, library queries, queue pages and playback. Search and library calls pass `config_entry_id`; player actions use the selected entity as the target. Reads that return data use `hass.callService` with `returnResponse`; browsing the contents of albums, playlists and artists uses `hass.callWS` with `media_player/browse_media`.
4. `src/api/normalize.ts` turns HA responses into view models such as `MediaItem`. The UI need not interpret provider-specific response shapes. `src/core/values.ts` contains guards for unchecked values; `core/sequencer.ts` helps views keep late results from replacing a newer query.
5. A row or tile emits `massha-play` with the item and optional playback options. The card calls `MaApi`, which obtains the **current** `hass` through its host callback. Before issuing a control, `core/guard.ts` verifies the target exists, is available and advertises the required feature bits. UI state controls what the user sees, but it never substitutes for this check. On rejection the UI shows a localized hint and sends no command. A favorite button is checked separately: an unpressed HA button can legitimately have state `unknown`.

## Shell, views and events

| Location | Responsibility |
| --- | --- |
| `src/massha-card.ts` | Registers the public card, supplies the editor and Lovelace sizing hooks, measures available width, owns the view pool, play menu and hints. |
| `src/panel/layout.ts`, `src/panel/layout/` | `massha-panel-layout`: navigation, content area, queue, player bar and overlays. `ViewPool` keeps one element per visited view; detached views retain their local state across navigation and resizing. |
| `src/panel/player-bar*`, `src/panel/now-playing-full*`, `src/panel/queue*` | Player bar and phone mini player, full-card player with shared transport behavior, and the queue list with paging and a basic fallback. |
| `src/views/` | Discover, Search, Library, Favorites, Radio, Audiobooks and Folders are navigation views. Speakers is a panel opened from the player, not a navigation tab. `shelves/` supplies row models and UI shared by collection views. |
| `src/components/` | Reusable Lit elements and utilities: covers, media rows and tiles, tile focus, scroll rows, skeletons, chips, slider, menus and hints. |
| `src/editor/` | `massha-card-editor` builds HA's `ha-form` schema, validates edits and emits cleaned card config without dropping unrelated dashboard fields. |

`src/components/events.ts` defines the UI events. They bubble and are composed so they cross shadow roots: `massha-open` opens an item, `massha-menu` requests its actions, and `massha-menu-close` dismisses the menu. `massha-speakers` and `massha-fullscreen` are handled by the shell, which manages overlay focus, Escape and focus restoration.

Queue updates are separate from DOM events. Successful queue-changing controls publish `queue-changed` on the API's own event target. `api/queue-cache.ts` shares in-flight and recent reads by player and medium between the queue, bar and full-card player. `core/capabilities.ts` inspects `hass.services` for paged queue reads and item jumps; a server-side refusal can disable the capability for that player for the session. `core/media-availability.ts` probes library and provider results before showing Radio or Audiobooks.

## Library navigation

Views call `ctx.openTab("library", params)` to open an item or a filtered list:

- `params.open`: `{ uri, mediaType, name, item? }` opens an album, playlist, artist or folder. The optional `item` is a `MediaItem`. [`parseOpen`](../src/views/library/model.ts) can take the URI and name from the item and infer the media type from the URI.
- `params.filter`: `{ mediaType?, favorite? }` selects a library category and/or sets the favorites-only switch. [`parseFilter`](../src/views/library.ts) ignores unknown categories and non-boolean `favorite` values.

### Folders

[`massha-folders`](../src/views/folders.ts) extends the Library view. It keeps the stack of levels (Back, scroll positions, focus, album and artist details) and replaces the overview with the root of Music Assistant's browse tree. The card opens items chosen in this view in the same stack instead of in the Library tab.

From 2027.1 on, Home Assistant lists that tree in `media_player/browse_media`. A request without an id returns the root: library folders, then Music Assistant's sources, then Home Assistant's own media sources. [`loadFolder`](../src/views/library/detail.ts) keeps only the middle part. A folder has the content type `folder` and an opaque id that goes back unchanged. Its other entries carry a normal Music Assistant URI for `play_media`; where Home Assistant has no media class (radio, episodes, audiobooks), `normalize.ts` reads the type from the URI. Music Assistant lists the live sources of the browsing speaker, so the shown folder loads again when another speaker is selected.

If the root contains no sources, `browseTree()` in `core/capabilities.ts` checks the Home Assistant version to tell an older release from an empty tree.

## Sizing and appearance

`panel/layout/mode.ts` selects a layout from the **card's width**: phone below 720 px, tablet at 720 px and wide at 1200 px. Shrinking past a breakpoint has a 24 px margin. Tablet and wide show navigation, content and queue above a player bar; phone uses a mini player and a bottom bar with overflow under **More**. Forcing `wide` keeps three columns even on a narrow card.

`panel/layout/size.ts` computes height independently of rendered content. Panel views supply the height. Sections default to full width and automatic rows; a fixed row count supplies height (`rows × 64 − 8` px, six-row minimum by default). Otherwise `panel_height` wins over the automatic height. Auto height is `width × 1.95` on phones and `width ÷ 1.6` with columns, capped by the available viewport below the header minus 48 px, but not below 376 or 504 px respectively. Masonry's `getCardSize()` reports the estimated height in 50 px units.

Styles in `src/` use HA theme variables rather than fixed colors. Shared surface and interaction colors in `components/styles.ts` mix theme colors so controls remain distinguishable even when two theme backgrounds coincide.

`src/i18n/en.ts` defines the typed, flat message keys; feature wrappers expose `t` for text and `tp` for plural messages. Other languages live in one file each under `src/i18n/locales/`. Rollup validates the files and embeds only their ordered values in the single JS asset. Translator notes are not bundled. The card and editor scope `lang` and `dir` to their hosts. Locale resolution uses `hass.locale.language` (or `hass.language`) and resolves aliases before falling back to shorter codes. Message lookup falls back per key via the base catalog to English. `Intl.PluralRules` selects forms for the catalog supplying the text; `Intl.NumberFormat` formats displayed numbers for the resolved locale, without changing playback times. See [Translating](TRANSLATING.md).

## Verifying changes

The Node test suite covers pure core and API logic, service payloads and stale-control rejection; happy-dom tests exercise UI events, focus, editor and view behavior. `test/build/bundle.test.mjs` builds and imports the actual bundle, checks registration and version consistency, and scans it for fixed colors. Use the fixture-backed preview for browser layout checks. See [Development](DEVELOPMENT.md) for commands and [Releasing](RELEASING.md) for the release checks.
