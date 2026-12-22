// Presets are URL parameters, not a second way to configure the card.
export const scenarios = {
  discover: { tab: "discover", data: "demo", mine: "1" },
  favorites: { tab: "favorites", data: "demo" },
  radio: { tab: "radio", data: "demo", media: "radio,audiobooks" },
  audiobooks: { tab: "audiobooks", data: "demo", media: "radio,audiobooks" },
  search: { tab: "search", search: "demo", more: "1" },
  "search-scrolled": { tab: "search", search: "demo", more: "1", scroll: "2000" },
  "search-filter": { tab: "search", search: "demo", more: "1", filter: "tracks", scroll: "1000", config: '{"search_limit":6}' },
  "search-recent": { tab: "search", recent: "night,demo" },
  "search-missing": { tab: "search", search: "zzz", library: "1" },
  album: { tab: "library", open: "library://album/21" },
  folders: { tab: "folders", queue: "jump" },
  folder: { tab: "folders", queue: "jump", folder: "Soundscapes/Rain" },
  "folders-missing": { tab: "folders", queue: "full" },
  speakers: { tab: "discover", panel: "speakers" },
  "speakers-group": { panel: "speakers", join: "media_player.living_room,media_player.kitchen" },
  "speakers-group-player": { panel: "speakers", player: "media_player.everywhere" },
  player: { tab: "discover", panel: "fullscreen" },
  "player-queue": { panel: "fullscreen-queue" },
  "player-queue-paged": { tab: "discover", panel: "fullscreen-queue", queue: "full", queuePaging: "1" },
  "player-speakers": { panel: "fullscreen", then: "speakers" },
  more: { tab: "radio", panel: "more", media: "radio,audiobooks" },
  bars: { gallery: "bars" },
  mini: { gallery: "bars", variant: "mini" },
  queue: { gallery: "queue" },
};

export function scenarioParams(search) {
  const given = new URLSearchParams(search);
  const name = given.get("scenario");
  if (name && !Object.hasOwn(scenarios, name)) throw new Error(`Unknown scenario: ${name}`);
  const params = new URLSearchParams(name ? scenarios[name] : {});
  for (const [key, value] of given) params.set(key, value);
  return params;
}
