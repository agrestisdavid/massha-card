// Measures of <massha-player-bar>. No Lit, no DOM. The rules it shares with the full-card player
// (what a view shows, seek hold, relevance of hass updates) are in ../now-playing-full/logic.ts.

/**
 * Drop times, then playback modes, then the inline volume slider as the bar narrows.
 */
export const BAR_DROP = {
  times: 1100,
  modes: 960,
  volume: 880,
} as const;

/** Height of the bar (px): two 40 px rows (transport, seek bar) and 4 px padding. */
export const PLAYER_BAR_HEIGHT_PX = 88;

/** Height of the mini player (phone layout, px): 44 px cover with 10 px above and below. */
export const MINI_PLAYER_HEIGHT_PX = 64;
