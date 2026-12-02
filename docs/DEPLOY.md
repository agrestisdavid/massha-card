# Deploying massha-card without HACS

Use this optional tool to test a local build on a Home Assistant instance you administer.
It installs the bundle separately from HACS. Use only one installation method at a time.

## Configuration

Target directory and Home Assistant URL have no built-in defaults: they are
private. The tool takes them, in this order, from

1. the options `--target-dir` and `--ha-url`,
2. the environment variables `MASSHA_TARGET_DIR` and `MASSHA_HA_URL`,
3. `deploy.config.json` in the repository root (git-ignored; another file with
   `--config <file>` or `MASSHA_DEPLOY_CONFIG`, `none` skips it).

Copy the example and fill in your values:

```sh
cp deploy.config.example.json deploy.config.json
```

```json
{
  "targetDir": "//homeassistant.local/config/www/massha-card",
  "haUrl": "https://homeassistant.example"
}
```

Only `targetDir` and `haUrl` are allowed (plus `$comment`). The token never goes
into this file.

## What it does

`node tools/deploy.mjs` runs these steps:

1. Reads the card file (default `dist/massha-card.js`) and computes its SHA-256.
   The first 10 hex characters are the **version**.
2. Checks the target directory, e.g. `//homeassistant.local/config/www/massha-card`.
   If it is missing, it is created. Only the last directory level is created, so
   an unreachable share fails instead of creating a local folder.
3. Connects to the Home Assistant WebSocket API, authenticates and lists the
   Lovelace resources. This happens **before** any file is written, so a wrong
   token, an unreachable instance or YAML resource mode stops the run early.
4. Saves the installed `massha-card.js` as `massha-card.prev.js` and installs the
   new file, then writes `massha-card.js.gz` (see below). Every file is written to
   a temp file first, read back, checked and then renamed into place. If the target
   already holds this exact version, the files stay as they are, so
   `massha-card.prev.js` keeps the real previous version.
5. Records the deploy (version, time, previous version, resource id) in a **local**
   state file, not in the served folder (see below).
6. Points the Lovelace resource at the new version: an existing resource with the
   path `/local/massha-card/massha-card.js` (any query) is updated to
   `/local/massha-card/massha-card.js?v=<version>` with type `module`; otherwise it
   is created. The changing `?v=` makes browsers load the new file instead of a
   cached one.
7. Downloads `<ha-url>/local/massha-card/massha-card.js?v=<version>` and checks that
   it has the same SHA-256, once as a plain request and once as a browser that
   accepts gzip (up to 3 attempts, 1 s apart).
8. Prints the version, resource id and URL. **Reload open dashboards** in every
   browser and the companion app afterwards (hard refresh).

Files in the target directory (everything here is readable without login under
`/local/massha-card/`):

| File | Content |
|---|---|
| `massha-card.js` | installed version (served as `/local/massha-card/massha-card.js`) |
| `massha-card.js.gz` | gzip of `massha-card.js` |
| `massha-card.prev.js` | previous version, used by `--rollback` |

### Compressed file

Home Assistant serves `/local` through aiohttp's `FileResponse`. When a browser
accepts gzip and `<file>.gz` exists next to the requested file, it sends that file
with `Content-Encoding: gzip` (aiohttp `web_fileresponse.py`, which also prefers a
`.br` sibling; the tool writes none). The tool therefore keeps
`massha-card.js.gz` in step with `massha-card.js`: before the card file changes,
the old `.gz` is removed, and afterwards the new one is written, so a browser never
gets another version than the plain file. The HTTP check verifies both answers;
`--status` reports a `.gz` that does not match. `--no-gzip` skips the file and
removes an existing one.

### Local deploy state

The state (`action`, `targetDir`, `version`, `sha256`, `deployedAt`,
`previousVersion`, `previousSha256`, `resourceId`, `resourceUrl`) lives on the
machine that deploys, one file per target directory. The tool refuses token-bearing
state fields, unexpected resource IDs, and returned URLs other than this card's
versioned `/local/` path. If HA returns unexpected metadata after a resource write,
check the installed file and resource (`--status`) before retrying.

State folder:

| System | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\massha-card\` |
| macOS | `~/Library/Application Support/massha-card/` |
| Linux | `$XDG_STATE_HOME/massha-card/` (default `~/.local/state/massha-card/`) |

`MASSHA_STATE_DIR` overrides the folder. Older versions of the tool kept a
`deploy.json` in the target directory, where anyone could read it under `/local`;
the next deploy or rollback reads it once (for the resource id) and removes it.

## Prerequisites

- **Node.js 24.** The tool has no npm dependencies; it uses the built-in
  `WebSocket`, `fetch`, `crypto` and `zlib`.
- **Access token.** A long-lived access token of an **administrator** (HA profile >
  Security > Long-lived access tokens), in the environment variable
  `HOMEASSISTANT_TOKEN`. Changing dashboard resources requires admin rights. The
  tool never prints the token; any occurrence in output is replaced by
  `[redacted]`. Do not put the token into files in this repository.
- **Transport.** With an `http://` URL the token travels **unencrypted** (`ws://`)
  to Home Assistant; the tool warns about it unless the host is this machine
  (`localhost`, an IPv4 literal in `127.0.0.0/8`, or `::1`), and names LAN addresses as such. Prefer an
  `https://` URL (e.g. a reverse proxy or remote access URL).
- **SMB access** to the Home Assistant `config` share with write permission
  (Samba share app on HA OS). The folder `config/www` must exist.
  - Windows: a UNC path such as `//homeassistant.local/config/www/massha-card`
    works directly once Windows has credentials for the share (e.g. open it once
    in Explorer and save the login).
  - macOS/Linux: mount the share and use the mount path, e.g.
    `/Volumes/config/www/massha-card` or `/mnt/ha-config/www/massha-card`.
- **Storage resource mode.** Lovelace resources must be managed in the UI (the
  default). In YAML resource mode the tool stops with the exact entry to add to
  `configuration.yaml`.

## Usage

```sh
npm run build                                   # creates dist/massha-card.js
node tools/deploy.mjs --dry-run                 # show what would happen, change nothing
node tools/deploy.mjs                           # deploy
node tools/deploy.mjs --status                  # read-only check of the installation
node tools/deploy.mjs --rollback --dry-run      # preview a rollback
node tools/deploy.mjs --rollback                # restore the previous version
node tools/deploy.mjs --help
```

The npm shortcuts `npm run deploy:dry`, `npm run deploy` (both build first),
`npm run deploy:status` and `npm run deploy:rollback` run the same commands.

Options and environment:

| Option | Environment | Default |
|---|---|---|
| `--file <path>` | | `dist/massha-card.js` |
| `--target-dir <dir>` | `MASSHA_TARGET_DIR` | `targetDir` in the config file, else required |
| `--ha-url <url>` | `MASSHA_HA_URL` | `haUrl` in the config file, else required |
| `--config <file>` | `MASSHA_DEPLOY_CONFIG` | `deploy.config.json` in the repository (`none`: no file) |
| `--no-gzip` | | write `massha-card.js.gz` |
| `--timeout <ms>` | | `15000` (per WebSocket step and HTTP request) |
| | `HOMEASSISTANT_TOKEN` | required |
| | `MASSHA_STATE_DIR` | see "Local deploy state" |
| | `MASSHA_VERIFY_ATTEMPTS`, `MASSHA_VERIFY_DELAY_MS` | `3`, `1000` (HTTP check retries) |

Options win over environment variables, which win over the config file.

Modes:

- `--dry-run`: reads the card file, the target directory and the resource list and
  prints the plan. It writes nothing and changes no resource. Works with
  `--rollback` as well.
- `--status`: shows the installed and previous version, the `.gz`, the deploy
  state, the matching resource entries and the HTTP check (plain and gzip).
  Read-only. Exit code 0 when everything is consistent, 1 with a list of problems
  otherwise.
- `--rollback`: swaps `massha-card.prev.js` and `massha-card.js` (the version
  rolled back from becomes the new `.prev.js`, so a second `--rollback` undoes
  the first), rewrites the `.gz`, points the resource at the restored version,
  checks it over HTTP and updates the deploy state.

Exit codes: `0` success, `1` error, `2` usage error (unknown or conflicting
options, invalid URL or timeout, no target directory or URL configured, invalid
config file, missing `HOMEASSISTANT_TOKEN`).

## Rollback

If a deployed version misbehaves:

```sh
node tools/deploy.mjs --rollback
```

Then reload the dashboards. A failed HTTP check after a deploy also suggests the
rollback. Only one previous version is kept; older builds can be redeployed from
their release or rebuilt from git with `--file`.

## Troubleshooting

- **"No target directory" / "No Home Assistant URL"**: create `deploy.config.json`
  (see "Configuration") or pass the options.
- **"Lovelace resources are managed in YAML mode"**: add the printed entry under
  `lovelace: resources:` in `configuration.yaml`, or switch the resource mode to
  storage. If the file was already written, the message says so.
- **"not an administrator"**: create the token with an admin account.
- **HTTP 404 in the check**: Home Assistant only serves `/local` if `config/www`
  existed when it started. If `www` was created afterwards, restart Home
  Assistant once.
- **SHA-256 mismatch**: something serves a different file (proxy cache, wrong
  host, a second `www` path). "for a gzip-accepting browser" means the `.gz` does
  not match: deploy again or use `--no-gzip`. Check `--ha-url`; roll back if needed.
- **Several resources for the card**: the tool updates the first and warns; remove
  the others in Settings > Dashboards > Resources, otherwise the card loads twice.
- **Timeouts**: check that Home Assistant is reachable; raise `--timeout` on slow
  links.

## Switching to HACS

After installing through HACS, remove the resource
`/local/massha-card/massha-card.js?v=…` in Settings > Dashboards > Resources and the
folder `config/www/massha-card` (including `massha-card.js.gz`), then check that the
card is loaded only once.

## Tests

```sh
node --test "test/deploy/*.test.mjs"
```

The tests use a temp target directory and an in-process fake Home Assistant (HTTP
`/local` with the `.gz` behaviour of aiohttp plus a dependency-free WebSocket
server). They never contact a real instance; the child processes get a fake token,
no `MASSHA_*` settings, no config file (`MASSHA_DEPLOY_CONFIG=none`) and a temp
state folder.
