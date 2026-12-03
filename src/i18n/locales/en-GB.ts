import type { RegionalLocale } from "../schema.ts";

export default {
  // common
  "common.tab.favorites": "Favourites",
  "common.favorite.missing": "{name} has no favourite button",
  "common.favorite.added": "Added to favourites",

  // discover
  "discover.row.favorite_playlists": "Favourite playlists",
  "discover.row.favorite_radio": "Favourite radio stations",

  // favorites
  "favorites.title": "Favourites",
  "favorites.refresh": "Refresh favourites",
  "favorites.loading": "Loading favourites",
  "favorites.count.one": "{count} favourite",
  "favorites.count.other": "{count} favourites",
  "favorites.status.partial": "Some favourites could not be loaded",
  "favorites.empty.title": "No favourites yet",
  "favorites.error.title": "Favourites could not be loaded",

  // library
  "library.favorites.label": "Favourites only",
  "library.empty.favorites": "No favourites in {category}.",

  // now-playing-full
  "now-playing-full.favorite": "Add to favourites",
  "now-playing-full.favorite.done": "Already a favourite",

  // panel
  "panel.nav.favorites": "Favourites",
} satisfies RegionalLocale;
