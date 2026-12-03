// Responsive player bar and phone mini player. Narrow bars replace the volume slider with a popover.

import { css, unsafeCSS } from "lit";
import { RAIL, focusRingRule } from "../../components/styles.ts";
import { BAR_DROP, MINI_PLAYER_HEIGHT_PX, PLAYER_BAR_HEIGHT_PX } from "./logic.ts";

/** Upper end of a container query "narrower than px". */
const below = (px: number) => unsafeCSS(`${px - 0.02}px`);

export const playerBarStyles = css`
  :host {
    display: block;
  }
  .wrap {
    container: pbar / inline-size;
  }
  /* The side columns share the room equally, so the transport stays centered; the right one
     never gets less than its controls with a short speaker name need (--pbar-side-min).
     The volume slider narrows with the bar (--pbar-volume) before the speaker name shortens. */
  .bar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--pbar-center) minmax(var(--pbar-side-min), 1fr);
    align-items: center;
    column-gap: 16px;
    box-sizing: border-box;
    height: ${unsafeCSS(PLAYER_BAR_HEIGHT_PX)}px;
    padding: 4px var(--massha-gutter, 16px);
    --pbar-center: clamp(13.5rem, 30cqi, 40rem);
    --pbar-volume: clamp(88px, 9cqi, 160px);
    --pbar-speaker-min: 8rem;
    --pbar-side-min: calc(40px + 2px + var(--pbar-volume) + 4px + var(--pbar-speaker-min));
  }

  /* Cover and title: one button that opens the full-card player */
  .now {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .open {
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 64px;
    margin: 0;
    padding: 4px 10px 4px 4px;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --massha-cover-size: 56px;
    --massha-cover-radius: 8px;
  }
  .open:hover {
    background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
  }
  .open:active {
    background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
  }
  .open:focus-visible {
    ${focusRingRule}
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title,
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    color: var(--primary-text-color);
    font-size: 0.9375rem;
    font-weight: 500;
    line-height: 1.3;
  }
  .title.quiet {
    font-weight: 400;
  }
  .sub {
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    line-height: 1.3;
  }

  /* Middle: transport above the seek bar */
  .center {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    height: 100%;
  }
  .controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
  }

  /* Right: volume and speaker */
  .side {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    min-width: 0;
  }
  .vol-inline {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .volume-slider {
    width: var(--pbar-volume);
  }
  .vol-compact {
    position: relative;
    flex: none;
    display: none;
    align-items: center;
  }
  .vol-pop {
    position: absolute;
    z-index: 3;
    inset-inline-end: 0;
    bottom: calc(100% + 8px);
    display: flex;
    align-items: center;
    gap: 4px;
    width: 15rem;
    padding: 4px 16px 4px 4px;
  }
  .vol-pop massha-slider {
    flex: 1 1 auto;
    min-width: 0;
    width: auto;
  }
  .bar .speaker {
    max-width: 14rem;
  }
  /* Narrow bars: times first, then shuffle/repeat, then the volume slider becomes an icon. */
  @container pbar (max-width: ${below(BAR_DROP.times)}) {
    .time {
      display: none;
    }
    .progress {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container pbar (max-width: ${below(BAR_DROP.modes)}) {
    .shuffle,
    .repeat {
      display: none;
    }
    /* Narrow: the title needs the room more than the transport needs the exact middle. */
    .bar {
      grid-template-columns: minmax(0, 1fr) var(--pbar-center) minmax(var(--pbar-side-min), max-content);
    }
  }
  @container pbar (max-width: ${below(BAR_DROP.volume)}) {
    .vol-inline {
      display: none;
    }
    .vol-compact {
      display: flex;
    }
    .bar {
      --pbar-side-min: calc(40px + 4px + var(--pbar-speaker-min));
    }
    /* Tablet width: the title needs the room as much as the speaker name. */
    .bar .speaker {
      max-width: 10rem;
    }
  }

  /* Mini player (phone): line, cover and titles, play/pause, next, speaker */
  .mini {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    height: ${unsafeCSS(MINI_PLAYER_HEIGHT_PX)}px;
    padding: 0 8px 0 calc(var(--massha-gutter, 12px) - 4px);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .mini .open {
    flex: 1 1 auto;
    min-height: 56px;
    padding: 4px 8px 4px 4px;
    gap: 12px;
    border-radius: 10px;
    --massha-cover-size: 44px;
    --massha-cover-radius: 6px;
  }
  .mini .title {
    font-size: 0.9375rem;
  }
  .mini .controls {
    flex: none;
    gap: 2px;
    min-height: 0;
  }
  .mini .icon-btn.main {
    width: 44px;
    height: 44px;
    --mdc-icon-size: 26px;
  }
  .mini .next {
    width: 44px;
    height: 44px;
    --mdc-icon-size: 26px;
  }
  .mini .speaker.icon-only {
    width: 44px;
    min-height: 44px;
    border-radius: 50%;
  }
  .line {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 2px;
    background: ${RAIL};
    pointer-events: none;
  }
  .line-fill {
    height: 100%;
    background: var(--primary-color);
  }
`;
