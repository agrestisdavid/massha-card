// Reads Music Assistant data over the HA connection and guards controls against current entity state.
// Reads reject with MaApiError; controls report failures to the host and resolve to false.

import { CapabilityMemory, queueCapabilities, type QueueCapabilities } from "../core/capabilities.ts";
import { MediaPlayerFeature as F, type FeatureNeed } from "../core/features.ts";
import { run, type GuardOptions, type GuardReason } from "../core/guard.ts";
import { findFavoriteButton, playerName } from "../core/players.ts";
import { t } from "../i18n/common.ts";
import type { HomeAssistant, NotifyLevel, ServiceCallResponse } from "../types.ts";
import { classifyError, errorMessage, isUserNotFoundError, type ErrorReason } from "./errors.ts";
import { normalizeBrowse, normalizeLibrary, normalizeQueue, normalizeSearch } from "./normalize.ts";
import { libraryData, playData, queuePaging, searchData } from "./service-data.ts";
import { QueueCache, type QueueSnapshot } from "./queue-cache.ts";
import type {
  BrowseResult,
  LibraryPage,
  LibraryParams,
  MediaItem,
  MediaType,
  PlayOptions,
  QueueInfo,
  QueuePageParams,
  RawBrowseItem,
  RawLibraryResponse,
  RawQueueResponse,
  RawSearchResponse,
  RepeatMode,
  SearchParams,
  SearchResults,
} from "./types.ts";

const MA_DOMAIN = "music_assistant";
const PLAYER_DOMAIN = "media_player";

/** What the API needs from the card. */
interface ApiHost {
  /** The current hass object (read at call time). */
  hass(): HomeAssistant | undefined;
  /** MA config entry id (configured or derived). */
  configEntryId(): string | undefined;
  /**
   * Music Assistant user mapped to the current Home Assistant user (config `ma_users`),
   * read at call time; undefined without a mapping or match — then the calls carry no
   * username and act as before (the integration's linked or household user).
   */
  maUsername?(): string | undefined;
  notify(text: string, level?: NotifyLevel): void;
}

export type MaApiErrorCode = "no_hass" | "no_config_entry" | "service";

/**
 * Fired on `api.events` after a successful action that changes a player's queue (play media,
 * clear, transfer, jump, next/previous). `detail.entityId` is the player whose queue changed.
 */
export const QUEUE_CHANGED = "queue-changed";

export type QueueAction = "play_media" | "clear" | "transfer" | "jump" | "next" | "previous";

export interface QueueChangedDetail {
  entityId: string;
  action: QueueAction;
}

/**
 * Reasons after which a refused get_queue page is not retried in the basic form: the basic call
 * would fail the same way (no MA queue, player gone, not allowed) or the failure is passing
 * (connection, timeout). Only the remaining ones (unsupported, invalid, not_found, unknown)
 * point at a server that cannot page its queue.
 */
const NO_QUEUE_FALLBACK: ReadonlySet<ErrorReason> = new Set<ErrorReason>([
  "no_hass",
  "no_config_entry",
  "config_entry",
  "entry_not_loaded",
  "no_queue",
  "unavailable",
  "unauthorized",
  "connection",
  "timeout",
]);

export { errorMessage, type ErrorReason } from "./errors.ts";

export class MaApiError extends Error {
  readonly code: MaApiErrorCode;
  /** Localized error reason; `code` distinguishes setup from service errors. */
  readonly reason: ErrorReason;
  /** Raw message from HA (English as a rule): for a title or a log, not as the shown text. */
  readonly raw: string;
  /** HA's error code, when there was one. */
  readonly haCode: string | undefined;

  constructor(code: MaApiErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "MaApiError";
    this.code = code;
    if (code === "service") {
      const classified = classifyError(cause ?? message);
      this.reason = classified.reason;
      this.raw = classified.raw;
      this.haCode = classified.haCode;
    } else {
      this.reason = code;
      this.raw = message;
      this.haCode = undefined;
    }
  }
}

/** Reason of any error (MaApiError or a raw HA rejection). */
export function errorReason(err: unknown): ErrorReason {
  return err instanceof MaApiError ? err.reason : classifyError(err).reason;
}

/** Raw message of any error, for a `title` or a log. */
export function rawError(err: unknown): string {
  return err instanceof MaApiError ? err.raw : errorMessage(err);
}

/**
 * Text for an error in the user's language: the own text of its reason (`error.<reason>` in
 * i18n/common.ts) when there is one, else "Failed: <raw message>" (unknown errors, where the
 * raw message is the best information).
 */
export function errorText(hass: HomeAssistant | undefined, err: unknown): string {
  return ownErrorText(hass, err) ?? t(hass, "error.service", { message: rawError(err) });
}

/**
 * Detail line under a localized error title (search, library): the own text of the reason, or
 * the raw message for unknown errors (put the raw message into the `title` in any case).
 */
export function errorDetail(hass: HomeAssistant | undefined, err: unknown): string {
  return ownErrorText(hass, err) ?? rawError(err);
}

function ownErrorText(hass: HomeAssistant | undefined, err: unknown): string | undefined {
  const reason = errorReason(err);
  if (reason === "no_hass") return t(hass, "guard.no_hass");
  return reason === "unknown" ? undefined : t(hass, `error.${reason}`);
}

/** Features needed per control, same meaning as HA's `required_features`. */
export const NEEDS = {
  playPause: F.PLAY | F.PAUSE,
  next: F.NEXT_TRACK,
  previous: F.PREVIOUS_TRACK,
  seek: F.SEEK,
  shuffle: F.SHUFFLE_SET,
  repeat: F.REPEAT_SET,
  volumeSet: F.VOLUME_SET,
  volumeMute: F.VOLUME_MUTE,
  turnOn: F.TURN_ON,
  turnOff: F.TURN_OFF,
  group: F.GROUPING,
  clearPlaylist: F.CLEAR_PLAYLIST,
  playMedia: F.PLAY_MEDIA,
  playQueueItem: F.PLAY_MEDIA,
  transfer: 0,
  favorite: 0,
} as const satisfies Record<string, FeatureNeed>;

export class MaApi {
  readonly host: ApiHost;
  /** queue-changed events (QUEUE_CHANGED, detail QueueChangedDetail). */
  readonly events = new EventTarget();
  /** Refusals of announced queue capabilities by the Music Assistant server, per player. */
  readonly capabilities = new CapabilityMemory();
  private readonly queues = new QueueCache();

  constructor(host: ApiHost) {
    this.host = host;
  }

  /* -------------------------------------------------------------- */
  /* Queue capabilities and change events                            */
  /* -------------------------------------------------------------- */

  /**
   * What the queue of `entityId` can do: the full list (get_queue with limit) and the jump
   * (play_queue_item), as HA announces them in hass.services and unless the player's server
   * refused them this session.
   */
  queueCapabilities(entityId: string | undefined): QueueCapabilities {
    return queueCapabilities(this.host.hass(), entityId, this.capabilities);
  }

  /** Calls `listener` with the player id after every change of a queue; returns the unsubscribe. */
  onQueueChanged(listener: (detail: QueueChangedDetail) => void): () => void {
    const handler = (ev: Event): void => listener((ev as CustomEvent<QueueChangedDetail>).detail);
    this.events.addEventListener(QUEUE_CHANGED, handler);
    return () => this.events.removeEventListener(QUEUE_CHANGED, handler);
  }

  private queueChanged(entityId: string | undefined, action: QueueAction): void {
    if (!entityId) return;
    this.events.dispatchEvent(new CustomEvent<QueueChangedDetail>(QUEUE_CHANGED, { detail: { entityId, action } }));
  }

  /* -------------------------------------------------------------- */
  /* Reads                                                           */
  /* -------------------------------------------------------------- */

  private requireHass(): HomeAssistant {
    const hass = this.host.hass();
    if (!hass) throw new MaApiError("no_hass", t(undefined, "guard.no_hass"));
    return hass;
  }

  private requireEntry(hass: HomeAssistant): string {
    const entry = this.host.configEntryId();
    if (!entry) throw new MaApiError("no_config_entry", t(hass, "error.no_config_entry"));
    return entry;
  }

  private async readService<T>(
    hass: HomeAssistant,
    service: string,
    data: Record<string, unknown>,
    entityId?: string,
  ): Promise<T | undefined> {
    try {
      const res = (await hass.callService(
        MA_DOMAIN,
        service,
        data,
        entityId ? { entity_id: entityId } : undefined,
        false,
        true,
      )) as ServiceCallResponse<T> | undefined;
      return res?.response;
    } catch (err) {
      // The MA server does not know the mapped user (invalid_username): retry once without
      // it — the linked/household user as before — and keep that error if it fails too.
      if (data.username !== undefined && isUserNotFoundError(err)) {
        const withoutUser: Record<string, unknown> = { ...data };
        delete withoutUser.username;
        return this.readService<T>(hass, service, withoutUser, entityId);
      }
      throw new MaApiError("service", errorMessage(err), err);
    }
  }

  async search(params: SearchParams): Promise<SearchResults> {
    const hass = this.requireHass();
    const data = searchData(this.requireEntry(hass), params, this.host.maUsername?.());
    return normalizeSearch(await this.readService<RawSearchResponse>(hass, "search", data));
  }

  async getLibrary(params: LibraryParams): Promise<LibraryPage> {
    const hass = this.requireHass();
    const data = libraryData(this.requireEntry(hass), params, this.host.maUsername?.());
    const raw = await this.readService<RawLibraryResponse>(hass, "get_library", data);
    return normalizeLibrary(raw, params);
  }

  /**
   * WS media_player/browse_media through a player (album/playlist → tracks, artist → albums,
   * folder → its entries). Without `uri`: the root of the player's media browser.
   */
  async browse(entityId: string, uri?: string, mediaType?: MediaType | string): Promise<BrowseResult> {
    const hass = this.requireHass();
    try {
      const raw = await hass.callWS<RawBrowseItem>({
        type: "media_player/browse_media",
        entity_id: entityId,
        ...(uri ? { media_content_id: uri, media_content_type: mediaType ?? "" } : {}),
      });
      return normalizeBrowse(raw);
    } catch (err) {
      throw new MaApiError("service", errorMessage(err), err);
    }
  }

  /**
   * The player's queue: details with current and next item. With `limit` (HA with core
   * PR 191243) also a page of items from `offset` on (`QueueInfo.page`). Throws MaApiError.
   */
  async getQueue(entityId: string, options: QueuePageParams = {}): Promise<QueueInfo | undefined> {
    const hass = this.requireHass();
    const paging = queuePaging(options);
    const raw = await this.readService<RawQueueResponse>(hass, "get_queue", paging ?? {}, entityId);
    return normalizeQueue(raw?.[entityId], entityId, paging);
  }

  /**
   * getQueue() with a page of items where the player can (queueCapabilities().items), else
   * the basic call. When the server refuses the page although HA announces it (e.g. an older
   * Music Assistant server), the basic call follows; if that works, the refusal is remembered
   * for the session and this player stays in the basic form (no `page`).
   */
  async getQueuePage(entityId: string, options: QueuePageParams): Promise<QueueInfo | undefined> {
    if (!this.queueCapabilities(entityId).items || !queuePaging(options)) return this.getQueue(entityId);
    try {
      return await this.getQueue(entityId, options);
    } catch (err) {
      if (NO_QUEUE_FALLBACK.has(errorReason(err))) throw err;
      const basic = await this.getQueue(entityId);
      this.capabilities.markFailed("queueItems", entityId);
      return basic;
    }
  }

  /**
   * Queue shared per player and medium (`key`, e.g. mediaKey()): the player views and queue column share a request. A running request for the key, or one
   * younger than `maxAgeMs`, is reused (whatever page it asked for); 0 asks again (shuffle,
   * clearing, queue-changed). With `page` the request is getQueuePage(): its answer serves
   * every consumer, the basic ones just ignore `page`.
   */
  queue(entityId: string, key: string, maxAgeMs?: number, page?: QueuePageParams): Promise<QueueInfo | undefined> {
    return this.queues.load(entityId, key, () => (page ? this.getQueuePage(entityId, page) : this.getQueue(entityId)), maxAgeMs);
  }

  /** State of the shared queue request for `entityId` and `key` (undefined: none yet). */
  peekQueue(entityId: string | undefined, key: string | undefined): QueueSnapshot | undefined {
    return entityId && key !== undefined ? this.queues.peek(entityId, key) : undefined;
  }

  /* -------------------------------------------------------------- */
  /* Controls (guarded)                                              */
  /* -------------------------------------------------------------- */

  /** Hint text for a guard rejection. */
  rejectText(reason: GuardReason, entityId: string | undefined): string {
    const hass = this.host.hass();
    if (reason === "no_hass") return t(hass, "guard.no_hass");
    if (!entityId) return t(hass, "guard.no_player");
    return t(hass, `guard.${reason}`, { name: playerName(hass, entityId) });
  }

  private readonly onReject = (reason: GuardReason, entityId: string | undefined): void => {
    this.host.notify(this.rejectText(reason, entityId), "warning");
  };

  private async control(
    entityId: string | undefined,
    needs: FeatureNeed,
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
    guardOptions?: GuardOptions,
    onError?: (err: unknown) => void,
  ): Promise<boolean> {
    const hass = this.host.hass();
    try {
      const result = await run(
        hass,
        entityId,
        needs,
        () => {
          // run() only invokes this callback after checking both the connection and this target.
          const call = (payload: Record<string, unknown>): Promise<unknown> =>
            hass!.callService(domain, service, payload, { entity_id: entityId! }, false);
          // The MA server does not know the mapped user (invalid_username): retry once without
          // it (the linked/household user as before). The first error is not reported.
          return call(data).catch((err: unknown) => {
            if (data.username === undefined || !isUserNotFoundError(err)) throw err;
            const withoutUser: Record<string, unknown> = { ...data };
            delete withoutUser.username;
            return call(withoutUser);
          });
        },
        this.onReject,
        guardOptions,
      );
      return result.ok;
    } catch (err) {
      onError?.(err);
      this.host.notify(errorText(hass, err), "error");
      return false;
    }
  }

  /** control() that reports a successful call as a change of `entityId`'s queue. */
  private async queueControl(
    action: QueueAction,
    entityId: string | undefined,
    needs: FeatureNeed,
    domain: string,
    service: string,
    data: Record<string, unknown> = {},
    onError?: (err: unknown) => void,
  ): Promise<boolean> {
    const ok = await this.control(entityId, needs, domain, service, data, undefined, onError);
    if (ok) this.queueChanged(entityId, action);
    return ok;
  }

  playMedia(entityId: string | undefined, media: MediaItem | string | readonly string[], options: PlayOptions = {}): Promise<boolean> {
    return this.queueControl("play_media", entityId, NEEDS.playMedia, MA_DOMAIN, "play_media", playData(media, options, this.host.maUsername?.()));
  }

  /**
   * Jumps to an item of the player's active queue (music_assistant.play_queue_item, HA core
   * PR 193471). When the server refuses it as too old, the jump is off for this player for the
   * session (queueCapabilities().jump).
   */
  playQueueItem(entityId: string | undefined, queueItemId: string): Promise<boolean> {
    return this.queueControl("jump", entityId, NEEDS.playQueueItem, MA_DOMAIN, "play_queue_item", { queue_item_id: queueItemId }, (err) => {
      if (entityId && errorReason(err) === "unsupported") this.capabilities.markFailed("playQueueItem", entityId);
    });
  }

  /** Moves the queue of `sourceId` (or the active one) to `targetId`. */
  async transferQueue(targetId: string | undefined, sourceId?: string, autoPlay?: boolean): Promise<boolean> {
    const data: Record<string, unknown> = {};
    if (sourceId) data.source_player = sourceId;
    if (autoPlay !== undefined) data.auto_play = autoPlay;
    const ok = await this.queueControl("transfer", targetId, NEEDS.transfer, MA_DOMAIN, "transfer_queue", data);
    if (ok && sourceId && sourceId !== targetId) this.queueChanged(sourceId, "transfer");
    return ok;
  }

  playPause(entityId: string | undefined): Promise<boolean> {
    return this.control(entityId, NEEDS.playPause, PLAYER_DOMAIN, "media_play_pause");
  }

  next(entityId: string | undefined): Promise<boolean> {
    return this.queueControl("next", entityId, NEEDS.next, PLAYER_DOMAIN, "media_next_track");
  }

  previous(entityId: string | undefined): Promise<boolean> {
    return this.queueControl("previous", entityId, NEEDS.previous, PLAYER_DOMAIN, "media_previous_track");
  }

  seek(entityId: string | undefined, positionSeconds: number): Promise<boolean> {
    const position = Math.max(0, Math.round(positionSeconds));
    return this.control(entityId, NEEDS.seek, PLAYER_DOMAIN, "media_seek", { seek_position: position });
  }

  shuffleSet(entityId: string | undefined, shuffle: boolean): Promise<boolean> {
    return this.control(entityId, NEEDS.shuffle, PLAYER_DOMAIN, "shuffle_set", { shuffle });
  }

  repeatSet(entityId: string | undefined, repeat: RepeatMode): Promise<boolean> {
    return this.control(entityId, NEEDS.repeat, PLAYER_DOMAIN, "repeat_set", { repeat });
  }

  /** Volume 0…1 (clamped, two decimals). */
  volumeSet(entityId: string | undefined, level: number): Promise<boolean> {
    const volume = Math.round(Math.min(1, Math.max(0, level)) * 100) / 100;
    return this.control(entityId, NEEDS.volumeSet, PLAYER_DOMAIN, "volume_set", { volume_level: volume });
  }

  volumeMute(entityId: string | undefined, muted: boolean): Promise<boolean> {
    return this.control(entityId, NEEDS.volumeMute, PLAYER_DOMAIN, "volume_mute", { is_volume_muted: muted });
  }

  turnOn(entityId: string | undefined): Promise<boolean> {
    return this.control(entityId, NEEDS.turnOn, PLAYER_DOMAIN, "turn_on");
  }

  turnOff(entityId: string | undefined): Promise<boolean> {
    return this.control(entityId, NEEDS.turnOff, PLAYER_DOMAIN, "turn_off");
  }

  /** Groups `members` with the leader `entityId`. */
  join(entityId: string | undefined, members: readonly string[]): Promise<boolean> {
    return this.control(entityId, NEEDS.group, PLAYER_DOMAIN, "join", { group_members: [...members] });
  }

  unjoin(entityId: string | undefined): Promise<boolean> {
    return this.control(entityId, NEEDS.group, PLAYER_DOMAIN, "unjoin");
  }

  clearPlaylist(entityId: string | undefined): Promise<boolean> {
    return this.queueControl("clear", entityId, NEEDS.clearPlaylist, PLAYER_DOMAIN, "clear_playlist");
  }

  /** Presses the MA "favorite current song" button of the player (adds only). */
  async pressFavorite(playerId: string | undefined): Promise<boolean> {
    const hass = this.host.hass();
    const playerCheck = await run(hass, playerId, NEEDS.favorite, async () => true, this.onReject);
    if (!playerCheck.ok) return false;
    const button = findFavoriteButton(hass, playerId);
    if (!button) {
      this.host.notify(t(hass, "favorite.missing", { name: playerName(hass, playerId!) }), "warning");
      return false;
    }
    return this.control(button, 0, "button", "press", {}, { allowUnknown: true });
  }
}
