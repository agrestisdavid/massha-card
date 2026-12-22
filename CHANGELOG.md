# Changelog

Notable changes are recorded here in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Optional `folders` navigation entry for Music Assistant's browse view: go through the folders of your sources and play what is in them, including sources that never appear in the library (for example myNoise). Add it to `tabs` or select it in the visual editor; the default navigation is unchanged. It needs Home Assistant 2027.1 or newer and says so on older releases. See the README for the limitations.

## [0.2.0] - 2026-12-21

### Added

- Optional `ma_users` maps Home Assistant users to Music Assistant users, so the library, favorites, search and playback show the Music Assistant library of whoever views the card. Without a match — or when Music Assistant does not know the mapped username — the card keeps its previous behavior. See the README for the YAML and the limitations.

[0.2.0]: https://github.com/agrestisdavid/massha-card/releases/tag/v0.2.0

## [0.1.3] - 2026-12-05

### Fixed

- In Home Assistant panel views, the card background now reaches the bottom edge on phones with a gesture area, while playback and navigation controls stay above it ([#1](https://github.com/agrestisdavid/massha-card/issues/1)).

[0.1.3]: https://github.com/agrestisdavid/massha-card/releases/tag/v0.1.3

## [0.1.2] - 2026-12-03

### Added

- Optional `playlists` and `podcasts` navigation entries open those library categories directly, even without the Library tab. Add them to `tabs` or select them in the visual editor; the default navigation is unchanged.
- `home_icon` sets the icon of the return link, with an icon picker in the visual editor.
- On larger cards, the menu button folds the navigation into an icon rail with tooltips, and the queue button collapses the queue column independently.

### Changed

- Only the artwork or track information in the player bar opens the full-card player; empty space in the bar no longer does.
- The sidebar shows the Music Assistant name next to the menu button, and the return link sits at the bottom of the sidebar, also in the icon rail.
- The side queue no longer repeats the current track above the list.
- The queue uses the same icon everywhere, and the full-card player's queue button sits beside the queue heading.

[0.1.2]: https://github.com/agrestisdavid/massha-card/releases/tag/v0.1.2

## [0.1.1] - 2026-12-03

### Added

- In the full-card player on larger cards, a queue button hides the side-by-side queue so the artwork uses the full width and stays centered; press it again to restore the queue. The dashboard queue column and the phone queue view are unchanged.

### Fixed

- Opening a media menu by right-click or long press no longer blocks clicks on other cards or after changing dashboards.

[0.1.1]: https://github.com/agrestisdavid/massha-card/releases/tag/v0.1.1

## [0.1.0] - 2026-12-03

Initial public release.

### Added

- Search, library browsing, favorites and discovery shelves, with radio and audiobook views when available.
- Full-card player, queue, speaker selection, grouping and queue transfer through the Home Assistant connection.
- Responsive layouts for panel, sections and masonry views, with theme colors and a visual editor.
- Translations for all 65 Home Assistant frontend languages, including right-to-left layouts for Arabic, Persian, Hebrew and Urdu.

[0.1.0]: https://github.com/agrestisdavid/massha-card/releases/tag/v0.1.0
