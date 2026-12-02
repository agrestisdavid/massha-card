// Common reactive inputs for content views and panel controls.

import { LitElement } from "lit";
import type { MaApi } from "../api/ma.ts";
import type { CardContext, HomeAssistant, ResolvedConfig, TabParams } from "../types.ts";

export class MasshaPanel extends LitElement {
  static override properties = {
    hass: { attribute: false },
    config: { attribute: false },
    playerId: { attribute: false },
    api: { attribute: false },
    ctx: { attribute: false },
    params: { attribute: false },
  };

  /** Home Assistant object. Updated when the card's relevant entities change. */
  declare hass: HomeAssistant | undefined;
  /** Validated card configuration with defaults applied. */
  declare config: ResolvedConfig | undefined;
  /** Selected player (media_player.*). */
  declare playerId: string | undefined;
  /** API layer (search, library, controls, …). */
  declare api: MaApi | undefined;
  /** selectPlayer / openTab / notify. */
  declare ctx: CardContext | undefined;
  /** Parameters from the last ctx.openTab() call for this view. */
  declare params: TabParams | undefined;
}
