// Layout and control styles for the radio view.

import { css } from "lit";

export const radioStyles = css`
  .top {
    flex: none;
    padding: 8px var(--collection-pad) 4px;
  }
  .field {
    max-width: 36rem;
  }
  .search-results {
    margin-top: 8px;
  }
  /* Results: one column, two on wide views. */
  .results,
  .sk-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    column-gap: 16px;
    padding: 0 calc(var(--collection-pad) - 8px);
  }
  @container shelf (min-width: 700px) {
    .results,
    .sk-list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
