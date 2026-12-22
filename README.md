# massha-card

![massha-card logo](docs/images/massha-card-logo.svg)

A Home Assistant dashboard card for browsing your Music Assistant library, choosing speakers and controlling playback.

![Discover shelves, navigation, queue and player bar in the dark theme](docs/images/wide-discover-dark.png)

The card uses your existing **Home Assistant connection**: no Music Assistant token, separate connection or extra integration. It follows the active dashboard theme and fits panel, sections and masonry views.

## What you can do

- **Find something to play.** Search across providers, browse albums and playlists, revisit favorites, or use Discover for recently played, newly added and less-heard music. Radio and Audiobooks appear only when stations or books are found in your library or from a provider.
- **Browse folders.** The optional Folders tab opens Music Assistant's browse view, including sources that never appear in the library. It needs Home Assistant 2027.1; [see below](#browse-the-folders-of-your-sources).
- **See what's next.** Tap the artwork or track information in the player bar to open the full-card player. On larger cards, the menu button switches the navigation to an icon rail, and the queue button collapses the queue independently. In the full-card player, use the button beside the queue heading to hide the queue and center the artwork; on a phone, switch between artwork and queue.
- **Move the music.** Open Speakers from the player to choose an output, adjust volume, group compatible speakers or transfer the queue. Controls check the current entity state and supported features when pressed, so a stale button won't send an unsupported command.
- **Use a keyboard or screen reader.** Controls have accessible names; arrow keys navigate chip rows, Escape closes overlays and focus returns to the opener. The UI follows Home Assistant’s language and supports [all Home Assistant frontend languages](docs/TRANSLATING.md), with English as the fallback.

| Search | Full-card player | Speakers |
| --- | --- | --- |
| ![Search in the light theme](docs/images/wide-search-light.png) | ![Full-card player with queue in the dark theme](docs/images/wide-player-dark.png) | ![Speaker controls in the light theme](docs/images/wide-speakers-light.png) |

| Tablet: album detail | Phone: Discover | Phone: player |
| --- | --- | --- |
| ![Album detail on a tablet](docs/images/tablet-album-dark.png) | ![Discover on a phone](docs/images/phone-discover-light.png) | ![Full-card player on a phone](docs/images/phone-player-dark.png) |

## Requirements

Home Assistant **2026.11.0 or newer**, with the built-in [Music Assistant integration](https://www.home-assistant.io/integrations/music_assistant/) connected to your Music Assistant server and at least one player. Tested with Home Assistant **2026.11.3** and Music Assistant server **2.10.x**.

| Queue feature | When it is available |
| --- | --- |
| Now playing, up next and item count | Basic queue on the tested setup. |
| Scroll through the full list | Requires `limit`/`offset` in `music_assistant.get_queue` ([core change](https://github.com/home-assistant/core/pull/191243), included in the 2026.12 release series). |
| Jump to an item | Also requires a Home Assistant release that includes [`music_assistant.play_queue_item`](https://github.com/home-assistant/core/pull/193471). |

No configuration switch is needed. The card detects the actions Home Assistant offers and falls back when the Music Assistant server doesn't support them.

## Installation

### Marketplace / HACS custom repository

<!-- ha-marketplace:exclude-start -->
[![Open massha-card in your Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=agrestisdavid&repository=massha-card&category=plugin)
<!-- ha-marketplace:exclude-end -->

1. In Home Assistant 2026.11 or newer, open **Settings → Marketplace → Add from link**. Connect GitHub if prompted. In the classic HACS interface, the equivalent is **HACS → ⋮ → Custom repositories**.
2. Enter `https://github.com/agrestisdavid/massha-card`, choose **Dashboard** if asked for the type, and select **Add**.
3. Open **massha-card** and install/download the release. Reload the frontend when prompted. On dashboards with UI-managed resources, the installer registers the module for you.
4. Edit your dashboard, select **Add card**, and choose **Music Assistant (massha)**.

### Manual installation

1. Download **`massha-card.js`** (not the source archive) from [Releases](https://github.com/agrestisdavid/massha-card/releases).
2. Copy it to `www/massha-card/massha-card.js` inside your Home Assistant configuration directory. Create the directories if needed.
3. In **Settings → Dashboards → ⋮ → Resources**, add `/local/massha-card/massha-card.js?v=0.2.0` as a **JavaScript module**. Enable Advanced Mode in your profile if Resources is hidden. If you manage resources in YAML, register the same URL with `type: module` instead.
4. Reload the dashboard and add the card. When updating manually, replace the file and change `?v=` to the new version.

## Configuration

This is enough to start; the card discovers your Music Assistant speakers:

```yaml
type: custom:massha-card
```

The **visual editor** lets you select and reorder speakers and navigation views, set the start view and adjust the home link. **Advanced** contains the height and Music Assistant config entry. You can also use YAML:

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `type` | string | `custom:massha-card` | Required by Home Assistant to select this card. |
| `entity` | media player entity ID | Automatic | Preferred initial speaker if listed or present in Home Assistant. Otherwise: first playing, first available, then first listed. |
| `players` | list of media player entity IDs | Discover speakers | Offer these speakers in this order, including explicitly listed hidden players. Automatic discovery sorts by name and excludes hidden entities and TV displays. |
| `layout` | string | `auto` | Switch by card width, force `phone`, or keep the three columns with `wide` (narrower columns below 1200 px). Legacy aliases: `compact` → `phone`, `panel` → `wide`. |
| `tabs` | list of strings | `discover`, `search`, `library`, `favorites`, `radio`, `audiobooks` | Navigation entries, in order. Add `playlists` or `podcasts` for direct access to either library category, even without the Library tab, or `folders` for [Music Assistant's browse view](#browse-the-folders-of-your-sources). The defaults stay unchanged. Set a nonempty list without duplicates. Radio and Audiobooks also depend on available media. See legacy behavior below. |
| `default_tab` | string | First configured entry (normally `discover`) | Start on a configured view or use `now_playing` to open the full-card player. Legacy `speakers` is ignored. |
| `home_title` | string | `Home Assistant` | Label of the return link, up to 200 characters. Blank uses the default. |
| `home_icon` | string | `mdi:home` | Icon of the return link (for example `mdi:home-assistant`). Choose it in the visual editor or set the icon ID in YAML. |
| `home_path` | string | `/` | Destination of the return link: a path starting with a single `/` or an HTTP(S) URL, at most 200 characters with no whitespace. Use `""` to hide the link. |
| `search_limit` | integer | `20` | Results per category per search request, from 1 to 100. |
| `panel_height` | CSS length or positive number | Automatic | Override the height when the dashboard does not supply one. Examples: `80vh`, `800px`; a number means pixels. |
| `config_entry_id` | string | Detect from speaker devices | Override the Music Assistant integration entry used for search and library reads. Not a token. |
| `ma_users` | mapping | No mapping | Map Home Assistant users to Music Assistant users so library, search and playback act as that user. YAML only; see below. |

**Legacy tab lists:** `now_playing` and `speakers` are accepted in `tabs` but do not become navigation entries. When a list contains either, the card prepends Discover, adds Favorites after Library if missing, and appends Radio and Audiobooks (without duplicates). If there are no current entries in the list, it uses the default list.

### Browse the folders of your sources

Some Music Assistant sources have no library items and only show up in its browse view, for example myNoise or the line-ins of a speaker. Add `folders` to `tabs` to reach them:

```yaml
type: custom:massha-card
tabs:
  - discover
  - search
  - library
  - favorites
  - folders
```

The tab starts with your sources. Open folders until you find something to play; albums, playlists and artists open in place, and Back returns to the folder.

This needs **Home Assistant 2027.1 or newer**, the first release that passes on Music Assistant's browse view ([core change](https://github.com/home-assistant/core/pull/196965)). On older releases the tab says so. What Home Assistant passes on also sets these limits:

- A folder shows its first entries only, about 500. A note appears below the list when there may be more.
- A folder cannot be played as a whole, only the items in it.
- Folder names such as "Artists" or "Live sources" stay in English, and sources have no logo.
- `ma_users` does not change what is listed here: you see the sources of the Music Assistant account linked to your Home Assistant user.

### A different library per Home Assistant user

Music Assistant can serve several users, each with their own sources, library and playlists. `ma_users` maps a Home Assistant user to a Music Assistant user, so the card shows the library of whoever is looking at the dashboard:

```yaml
type: custom:massha-card
ma_users:
  # Home Assistant user id (stable; recommended):
  "<ha-user-id>": "family_music"
  # Or the display name as shown in Home Assistant:
  "Kids Tablet": "kids_music"
```

- Keys are matched against the current user's id first, then their display name; the id wins when both match.
- The mapping applies to the library, favorites, search and playback (`get_library`, `search`, `play_media`).
- Without a mapping, without a match, or when Music Assistant does not know the mapped username, the card behaves exactly as before: the Music Assistant account linked to the Home Assistant user (or the household account). This fallback is silent.
- The media browser used for browsing items (`media_player/browse_media`) has no username parameter. It shows the default user's browse tree or, from Home Assistant 2027.1 on, the one of the linked Music Assistant account.
- This is a YAML-only option: the visual editor does not show it, but keeps the value when saving.

### Panel view with a kiosk return link

Use this view when the card should fill the dashboard. Point `home_path` at the view you want to get back to when the sidebar is hidden.

```yaml
views:
  - type: panel
    title: Music
    path: music
    cards:
      - type: custom:massha-card
        home_title: Overview
        home_icon: mdi:home-assistant
        home_path: /lovelace/0
```

### Sections view with a fixed height

```yaml
views:
  - type: sections
    title: Listen
    sections:
      - type: grid
        cards:
          - type: custom:massha-card
            grid_options:
              rows: 12
```

## How the card fits

| Card width in `auto` | Layout |
| --- | --- |
| 1200 px and up | Navigation, content and queue columns above a player bar. |
| 720–1199 px | The same three columns, with narrower navigation and queue. |
| Below 720 px | Content, mini player and bottom navigation; additional entries are under **More**. |

These thresholds use **card width**, not screen width. When shrinking, the card allows 24 px before switching back so a scrollbar won't keep changing the layout.

- **Panel:** fills the view. On phones, the background extends into the [gesture area](docs/images/phone-panel-safe-area.png), while the controls stay above it.
- **Sections:** takes the full section width by default. Fixed `grid_options.rows` take priority over `panel_height` (default minimum six rows, unless overridden by dashboard grid options; 12 rows give 760 px).
- **Sections with automatic rows, or masonry:** `panel_height` wins if set (minimum 376 px). Otherwise height is about 1.95 × width on phones, or width ÷ 1.6 with columns. It is capped at the space below the dashboard toolbar minus 48 px, unless that would be shorter than the minimum (376 px on phones, 504 px with columns).

## Troubleshooting

- **Card missing or still on an old version?** Check that there is exactly one resource for the card, its URL works and its type is JavaScript module. For a manual install, change the version in the URL. Hard refresh the browser, or reset the frontend cache in the Companion app.
- **Artwork missing on an HTTPS dashboard?** An HTTP-only Music Assistant artwork URL is mixed content. The card shows a placeholder rather than loading it. Configure a browser-reachable HTTPS artwork endpoint; don't disable browser security.
- **Playback works but search or library doesn't?** The card normally finds the Music Assistant entry using the frontend's entity and device registries without admin access. If the entry is missing or ambiguous, ask a dashboard administrator to select the correct Music Assistant instance under **Advanced → Music Assistant instance** (or set `config_entry_id`). This selects an instance; it does not grant access to restricted actions or players.

## Development and license

See [Development](docs/DEVELOPMENT.md) for the mock preview and checks, [Architecture](docs/ARCHITECTURE.md) for the code structure, and the [changelog](CHANGELOG.md) for release notes. The card’s own code uses the [MIT License](LICENSE). The release file also contains Lit under the BSD-3-Clause license; see [Third-party notices](THIRD_PARTY_NOTICES.md).
