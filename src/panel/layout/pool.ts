// Caches one element per view to preserve local state. Hidden views are detached to stop timers.

import type { MasshaPanel } from "../../components/panel.ts";
import type { PanelProps, TabId } from "../../types.ts";

/** Element of each view. The modules registering them are imported by the card and the layout. */
export const VIEW_TAGS = {
  now_playing: "massha-now-playing-full",
  discover: "massha-discover",
  search: "massha-search",
  library: "massha-library",
  playlists: "massha-library",
  podcasts: "massha-library",
  folders: "massha-folders",
  speakers: "massha-speakers",
  favorites: "massha-favorites",
  radio: "massha-radio",
  audiobooks: "massha-audiobooks",
} as const satisfies Record<TabId, string>;

/** Only set changed Lit properties, so cached views keep their independent update cycles. */
export function applyPanelProps(target: PanelProps, props: PanelProps): void {
  const copy = <K extends keyof PanelProps>(key: K): void => {
    if (target[key] !== props[key]) target[key] = props[key];
  };
  copy("hass");
  copy("config");
  copy("playerId");
  copy("api");
  copy("ctx");
  copy("params");
}

export class ViewPool {
  private readonly views = new Map<TabId, MasshaPanel>();

  /** The element of `id` with `props` applied; created on first use. */
  get<I extends TabId>(id: I, props: PanelProps): HTMLElementTagNameMap[(typeof VIEW_TAGS)[I]];
  get(id: TabId, props: PanelProps): MasshaPanel {
    let el = this.views.get(id);
    if (!el) {
      if (id === "playlists" || id === "podcasts") {
        const library = document.createElement(VIEW_TAGS[id]);
        library.section = id;
        el = library;
      } else {
        el = document.createElement(VIEW_TAGS[id]);
      }
      this.views.set(id, el);
    }
    applyPanelProps(el, props);
    return el;
  }

  /** The element of `id` if it was created already (no properties applied). */
  peek(id: TabId): MasshaPanel | undefined {
    return this.views.get(id);
  }

  /** Views created so far. */
  get size(): number {
    return this.views.size;
  }
}
