// mdi icon names used by shared components. Rendered with <ha-icon icon="mdi:…">.

import type { MediaType } from "../api/types.ts";

const TYPE_ICONS: Record<MediaType, string> = {
  track: "mdi:music-note",
  album: "mdi:album",
  artist: "mdi:account-music",
  playlist: "mdi:playlist-music",
  radio: "mdi:radio",
  podcast: "mdi:podcast",
  podcast_episode: "mdi:podcast",
  audiobook: "mdi:book-open-page-variant",
  folder: "mdi:folder-music",
  genre: "mdi:music-box-multiple",
  unknown: "mdi:music",
};

export function typeIcon(mediaType: MediaType | undefined): string {
  return TYPE_ICONS[mediaType ?? "unknown"] ?? TYPE_ICONS.unknown;
}

export const ICONS = {
  play: "mdi:play",
  pause: "mdi:pause",
  more: "mdi:dots-vertical",
  menu: "mdi:menu",
  queue: "mdi:playlist-music",
  next: "mdi:skip-next",
  previous: "mdi:skip-previous",
  playNext: "mdi:playlist-play",
  add: "mdi:playlist-plus",
  replace: "mdi:playlist-remove",
  radio: "mdi:all-inclusive",
  open: "mdi:chevron-right",
  close: "mdi:close",
  search: "mdi:magnify",
  library: "mdi:bookshelf",
  speakers: "mdi:speaker-multiple",
  speaker: "mdi:speaker",
  info: "mdi:information-outline",
  warning: "mdi:alert-outline",
  error: "mdi:alert-circle-outline",
} as const;
