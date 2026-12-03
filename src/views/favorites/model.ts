// Favorites view: groups and their loading. No Lit, no DOM.
// - One get_library per group (favorite: true, last played first), all in parallel; each group
//   has its own state and LatestOnly, so a slow or failing group never holds up or breaks the
//   others, and an older answer never overwrites a newer one.
// - A refresh keeps the shown items until the new answer is there (no skeleton flash).

import { MaApiError, errorMessage, type MaApi, type MaApiErrorCode } from "../../api/ma.ts";
import type { LibraryOrder, LibraryParams, MediaItem } from "../../api/types.ts";
import { LatestOnly } from "../../core/sequencer.ts";
import type { CategoryLabel } from "../../i18n/common.ts";
import { uniqueByUri, type LibraryCategory } from "../library/model.ts";

type GroupView = "tiles" | "list";

interface FavoriteGroup {
  readonly mediaType: LibraryCategory;
  /** Plural name in common.ts. */
  readonly label: CategoryLabel;
  readonly view: GroupView;
  /** Items asked for (the view shows them all; "Show all" leads to the library). */
  readonly limit: number;
  /** Shown only when there are favorites: no skeleton while it loads (podcasts, audiobooks). */
  readonly optional: boolean;
}

export const TILE_LIMIT = 20;
export const TRACK_LIMIT = 10;
const FAVORITES_ORDER: LibraryOrder = "last_played_desc";

/** Fixed order of the groups. */
export const FAVORITE_GROUPS: readonly FavoriteGroup[] = [
  { mediaType: "playlist", label: "types.playlists", view: "tiles", limit: TILE_LIMIT, optional: false },
  { mediaType: "album", label: "types.albums", view: "tiles", limit: TILE_LIMIT, optional: false },
  { mediaType: "artist", label: "types.artists", view: "tiles", limit: TILE_LIMIT, optional: false },
  { mediaType: "track", label: "types.tracks", view: "list", limit: TRACK_LIMIT, optional: false },
  { mediaType: "radio", label: "types.radio", view: "tiles", limit: TILE_LIMIT, optional: false },
  { mediaType: "podcast", label: "types.podcasts", view: "tiles", limit: TILE_LIMIT, optional: true },
  { mediaType: "audiobook", label: "types.audiobooks", view: "tiles", limit: TILE_LIMIT, optional: true },
];

/** Request of one group. */
function favoritesRequest(group: FavoriteGroup): LibraryParams {
  return { mediaType: group.mediaType, favorite: true, orderBy: FAVORITES_ORDER, limit: group.limit };
}

type GroupStatus = "idle" | "loading" | "ready" | "error";

export interface GroupState {
  readonly group: FavoriteGroup;
  status: GroupStatus;
  items: MediaItem[];
  /** A full page came back: the library may have more. */
  hasMore: boolean;
  /** The error itself (errorDetail()) and its raw message (title only). */
  failure: unknown;
  error: string | undefined;
  errorCode: MaApiErrorCode | undefined;
  /** An answer (items or empty) came at least once. */
  loaded: boolean;
  readonly seq: LatestOnly;
}

/**
 * What a group shows: its items, a skeleton (first load), an error, or nothing (empty, or an
 * optional group that is still loading).
 */
type GroupDisplay = "items" | "skeleton" | "error" | "hidden";

export function groupDisplay(state: GroupState): GroupDisplay {
  if (state.items.length > 0) return "items";
  if (state.status === "error") return "error";
  if (state.status !== "loading" && state.status !== "idle") return "hidden";
  // First load, or a retry after an error: a skeleton (optional groups stay out). A refresh of
  // a group that was empty shows nothing, so nothing jumps.
  return !state.group.optional && (!state.loaded || state.failure !== undefined) ? "skeleton" : "hidden";
}

interface FavoritesHost {
  api(): MaApi | undefined;
  /** Called after every state change (re-render). */
  changed(): void;
}

export class FavoritesStore {
  readonly host: FavoritesHost;
  private readonly states = new Map<LibraryCategory, GroupState>();

  constructor(host: FavoritesHost) {
    this.host = host;
    for (const group of FAVORITE_GROUPS) {
      this.states.set(group.mediaType, {
        group,
        status: "idle",
        items: [],
        hasMore: false,
        failure: undefined,
        error: undefined,
        errorCode: undefined,
        loaded: false,
        seq: new LatestOnly(),
      });
    }
  }

  get(mediaType: LibraryCategory): GroupState {
    return this.states.get(mediaType)!;
  }

  /** All groups in their fixed order. */
  all(): GroupState[] {
    return FAVORITE_GROUPS.map((g) => this.get(g.mediaType));
  }

  /** True while any group loads. */
  get loading(): boolean {
    return this.all().some((s) => s.status === "loading");
  }

  /** True once every group has an answer (items, empty or error). */
  get settled(): boolean {
    return this.all().every((s) => s.status === "ready" || s.status === "error");
  }

  /** Loads every group in parallel. */
  loadAll(): Promise<void> {
    return Promise.all(FAVORITE_GROUPS.map((g) => this.load(g.mediaType))).then(() => undefined);
  }

  /** Loads one group; older answers of that group are discarded. */
  async load(mediaType: LibraryCategory): Promise<void> {
    const state = this.get(mediaType);
    state.status = "loading";
    this.host.changed();
    try {
      const api = this.host.api();
      if (!api) throw new MaApiError("no_hass", "no api");
      const result = await state.seq.run(() => api.getLibrary(favoritesRequest(state.group)));
      if (result.stale) return;
      state.items = uniqueByUri(result.value.items);
      state.hasMore = result.value.hasMore;
      state.status = "ready";
      state.loaded = true;
      state.failure = undefined;
      state.error = undefined;
      state.errorCode = undefined;
    } catch (err) {
      state.items = [];
      state.hasMore = false;
      state.status = "error";
      state.failure = err;
      state.error = errorMessage(err);
      state.errorCode = err instanceof MaApiError ? err.code : undefined;
    }
    this.host.changed();
  }
}
