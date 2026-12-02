# Live preview with real Home Assistant data (read-only)

Before the card is installed in Home Assistant, `tools/live-preview/` runs the built
`dist/massha-card.js` against a real Home Assistant instance. It shows the formats the
anonymized fixtures cannot show, such as `get_queue` during playback, `entity_picture`
through the HA proxy, real browse/search answers, registry entries and favorite buttons.
The page cannot control anything: every call that is not a read is refused.

## Safety model

```
browser ──HTTP──▶ local server (127.0.0.1) ──WebSocket + token──▶ Home Assistant
          page, snapshot, events,       allowlist (policy.mjs)
          service/ws calls, images      token scrubbing (redact.mjs)
```

- **The token stays in Node.** The server reads the long-lived token from
  `HOMEASSISTANT_TOKEN` and uses it only for the WebSocket `auth` message
  (`ha-client.mjs`). Snapshots, server-sent events, JSON replies, call logs, errors,
  CLI messages and text reports are scrubbed for that token. This does not anonymize
  other private data, and binary images and screenshot pixels are not scrubbed.
- **Allowlist for calls from the card** (`policy.mjs`). Everything else is blocked before it
  reaches Home Assistant, logged, and answered with HTTP 403
  `{error: {code: "live_preview_blocked", message}}`; the card sees an error like any
  failed HA call.
  - `music_assistant.search`, `music_assistant.get_library`, `music_assistant.get_queue`,
    each only with `return_response` (`get_queue` only with `target.entity_id` of
    `media_player` entities, the other two without target),
  - WS `media_player/browse_media` with only `entity_id`, `media_content_id`,
    `media_content_type`.
  - Blocked are therefore `play_media`, `transfer_queue`, all `media_player.*` services
    (play/pause, seek, volume, shuffle, repeat, join/unjoin, turn on/off, …), `button.press`
    and every other service or WS command.
- **Images.** Relative HA URLs (`/api/…`, `/local/…`, `/media/…`, `/static/…`), above all
  `entity_picture` = `/api/media_player_proxy/…?token=…`, are forwarded with GET/HEAD only
  and **without any credentials**: they carry the short-lived access token of the state,
  exactly as in the HA frontend. Cookies and `Authorization` from the browser are dropped,
  `Set-Cookie` from HA is not passed on. Only successful raster image responses are
  forwarded, with their binary body unchanged. Non-images and SVG are refused without
  exposing their bodies. Only the image content type, length (unless decoded), ETag,
  Last-Modified and Expires can pass; credential-bearing metadata is discarded. The
  proxy sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Local only.** The server binds to `127.0.0.1`, accepts only its own `Host` header
  (no DNS rebinding) and only `application/json` POST bodies. `--host` with an address
  outside loopback (`127.0.0.0/8`, `::1` or `localhost`, bound as `127.0.0.1`) is refused unless `--allow-remote` is given as well; then the server
  prints a warning and also answers the bind address (with `0.0.0.0`/`::` the addresses of
  all interfaces). The `Host` check is no access control: everyone who reaches the address
  sees the data below.
- **What the server reads from HA on its own** (read-only): `get_states` plus
  `subscribe_events state_changed`, `config/entity_registry/list_for_display`,
  `config/device_registry/list` (refreshed on `*_registry_updated`), `frontend/get_themes`
  and the `language` of `get_config` (nothing else of the core config is kept).
- **What it keeps and gives to the browser** (snapshot and server-sent events): only what
  the card needs, i.e. the states and registry entries of `media_player.*` and of the
  `button.*` entities of the platform `music_assistant`, and the devices of these entities
  reduced to `id`, `name`, `name_by_user`, `config_entries`, `primary_config_entry`,
  `area_id`, `manufacturer`, `model` (no connections, identifiers, serial numbers or
  configuration URLs). Cameras with their access tokens, persons with locations, alarm
  panels and every other entity are dropped on arrival, also in `state_changed` events.
  The call log (`calls.jsonl`) and `raw-responses.json` stay in the private output folder.
- **Private output paths.** Use a directory owned by your account, such as the default.
  Before writing, `--log-dir` and `--out` resolve the nearest existing ancestor, append
  any remaining components, and reject a canonical target inside the repository.
  On Unix, existing ancestors must be owned by your account or root; group- or
  world-writable ancestors must have the sticky bit. The output directory and files
  must be yours with no group or other permissions (new directories: `0700`; files:
  `0600`). On Windows, privacy depends on folder ACLs instead; use your private user
  temp folder or restrict a custom folder's ACL.
- **Trust the containing directories.** The writer refuses a symbolic link at the final
  *file* component and uses no-follow on open where supported. Before truncating or
  appending, it checks that the opened file is regular and has only one link. Parent
  directories are checked by path, not held open. These checks do **not** protect
  against another user swapping directories while the program runs. On a shared
  system, choose a location where other users cannot replace any directory on the path.

## Usage

```bash
npm run build
# Set HOMEASSISTANT_TOKEN and configure the HA URL (see below).
node tools/live-preview/server.mjs            # http://127.0.0.1:5174/live/
```

Options: `--port 5174`, `--host 127.0.0.1` (another address only with `--allow-remote`),
`--lang de|en` (default: HA language),
`--log-dir <dir>` (default `%TEMP%/massha-live/server`), `--ha-url <url>`. The HA URL comes
from `--ha-url`, then `MASSHA_HA_URL`, then `HOMEASSISTANT_URL`, then `haUrl` in the
[deploy config](DEPLOY.md#configuration). Both `npm run live` and `npm run live:shots`
accept `--config <file>` (else `MASSHA_DEPLOY_CONFIG`, else the git-ignored
`deploy.config.json` at the repository root; `none` skips the file). Without a URL,
they stop before connecting. **Prefer HTTPS**: HTTP to a non-loopback host prints a
warning before authentication, but is allowed for trusted networks.

Page parameters: `theme=<HA theme>:light|dark` (any theme from `frontend/get_themes`,
default: HA's default theme in light mode) or `ha:light|ha:dark` (HA's default look, the
variables of `dev/themes.js`), `lang=de|en`, `tab=discover|search|library|favorites|radio|audiobooks|now_playing`,
`panel=speakers` (open the speaker sheet after mount; `tab=speakers` is an alias),
`player=media_player.…`, `width=<card px>`, `shot=1` (card only), `config=<JSON>`.

The page builds `hass` like the HA frontend: `states`, `entities` (mapped from the
compressed `list_for_display` format), `devices`, `locale`, `themes.darkMode`,
`user.is_admin = false`, `callService`, `callWS`. Theme variables are applied like HA's
`applyThemesOnElement`: HA's default variables underneath, then the theme, then its
`modes.light|dark`. `<ha-card>` and `<ha-icon>` come from the preview shims
(`dev/shims.js`).

## Screenshots and evaluation

```bash
npm run build
node tools/live-preview/shots.mjs [--sizes 390x844,1280x800] [--themes ha:light,ha:dark]
  [--views now_playing,search,library,album,speakers,foreign,empty,blocked] [--lang de] [--out <dir>]
```

1. **Probe:** in a page, through `card.api` (so through the allowlist): which players the
   card offers, their favorite buttons, groups and queue state, the derived
   `config_entry_id` against the `primary_config_entry` of the MA devices, every
   `get_library` type, paging, favorites filter, sort order, a search and the artist search,
   browse of an album, a playlist and an artist, `get_queue` of every MA player. All timed.
2. **Views**, each in its own page at every size and theme: the player, library and speakers panel, a search with a
   term taken from the first library album (so it has hits), the album detail of that
   album, a player fed by another source (`active_queue: null`), an available player without
   media, and `blocked`: one deliberate click on play/pause, which the bridge must refuse.
   `scenario` identifies the requested screenshot. `info.navigationView` and `info.overlay`
   record the actual card state separately (for example `discover` and `speakers`).
   Recorded per view: console warnings/errors, exceptions, failed requests, HTTP errors,
   bridge calls with time and blocked calls, image proxy requests, rows/covers/images on
   screen.
3. **Field comparison** (`shape.mjs`): the live answers seen by the bridge against
   `test/fixtures/` (search, library per type, queue, browse, MA player states, favorite
   buttons, registry entries, devices); only paths and types, never values.

Output (real names and titles!) goes to `%TEMP%/massha-live/<timestamp>/` (on Unix,
`$TMPDIR/massha-live-<uid>/<timestamp>/` under the OS temp folder) and never into
the repository (`--out` inside the repo is refused): `live-<view>-<theme>-<digest>-<size>.png`,
`report.md`, `report.json`, `raw-responses.json`, `calls.jsonl`.

## Files

| File | Role |
|---|---|
| `tools/live-preview/server.mjs` | HTTP server, CLI, `startLivePreview()` |
| `tools/live-preview/bridge.mjs` | HA view (states, registries, themes), allowlisted calls, call log |
| `tools/live-preview/policy.mjs` | allowlist for services, WS and proxied paths |
| `tools/live-preview/ha-client.mjs` | HA WebSocket client (auth, commands, events) |
| `tools/live-preview/hass-store.mjs` | registry/state mapping, theme variables |
| `tools/lib/redact.mjs` | token scrubbing |
| `tools/live-preview/shape.mjs` | field comparison for the report |
| `tools/live-preview/shots.mjs` | screenshots and evaluation |
| `tools/live-preview/page/` | live page (`index.html`, `live.js`) |
| `test/live-preview/` | tests with a fake HA (no network): allowlist, 403 before HA, token never in answers, proxy without credentials |

## Limits

- The live adapter does not supply `hass.services`, so the preview shows the basic queue;
  it cannot detect or verify HA's paged queue support.
- No reconnect: if the HA connection drops, the page shows "HA disconnected"; restart the server.
- `<ha-card>`/`<ha-icon>` are the preview shims, not HA's components; fonts and HA's own
  default variables are approximations (`dev/themes.js`).
- HA 2026.11 sends a new short key `np` in `list_for_display` (and no longer `hn`); the
  page leaves it out because its frontend name is unknown. The card does not use either.
- Only reads can be verified. Playback, grouping and transfer stay untested here by design.
