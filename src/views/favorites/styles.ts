// Layout and control styles for the favorites view.

import { css } from "lit";
import { groupHeadingActions } from "../../components/styles.ts";

export const favoritesStyles = css`
  :host {
    display: block;
    height: 100%;
    --collection-pad: var(--massha-gutter, 16px);
  }
  .root {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    container: fav / inline-size;
    --massha-tile-size: clamp(120px, 15cqi, 160px);
  }
  h2 {
    margin: 0;
    color: var(--primary-text-color);
    font-size: 1.25rem;
    font-weight: 500;
    line-height: 1.3;
  }

  /* Groups */
  .group {
    margin-top: 8px;
  }
  .group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 40px;
    padding: 0 calc(var(--collection-pad) - 4px) 0 var(--collection-pad);
  }
  ${groupHeadingActions}

  /* Track list: one column, two on wide views. */
  .list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    column-gap: 16px;
    padding: 0 calc(var(--collection-pad) - 8px);
  }
  @container fav (min-width: 860px) {
    .list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  /* Skeletons (first load): same size as the real tiles and rows, calm pulse. */
  .sk-tile.round .sk-art {
    border-radius: 50%;
  }
  .sk-list {
    padding: 0 calc(var(--collection-pad) - 8px);
  }

`;
