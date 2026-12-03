// Playback controls shared by both players, including visibility-aware progress updates.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { NEEDS } from "../../api/ma.ts";
import type { QueueInfo } from "../../api/types.ts";
import "../../components/cover.ts";
import { SPEAKERS_EVENT, fire, type ToggleEventDetail } from "../../components/events.ts";
import { coverSource, hasMaQueue, isGroupPlayer, mediaKey, playerStatus, queueKey } from "../../components/player-info.ts";
import { ICONS } from "../../components/icons.ts";
import { MasshaPanel } from "../../components/panel.ts";
import type { SliderChangeDetail } from "../../components/slider.ts";
import "../../components/slider.ts";
import { supports } from "../../core/features.ts";
import { findFavoriteButton, playerName } from "../../core/players.ts";
import { currentPosition, formatTime, isProgressRunning, mediaDuration } from "../../core/progress.ts";
import { VisibilityTracker } from "../../core/visibility.ts";
import { t as tc } from "../../i18n/common.ts";
import { t } from "../../i18n/now-playing-full.ts";
import type { HassEntity, HomeAssistant } from "../../types.ts";
import {
  REPEAT_ICONS,
  SEEK_KEY_STEP_S,
  heldPosition,
  isMuted,
  nextRepeat,
  playerHassRelevant,
  repeatOf,
  showsProgress,
  shuffleOf,
  volumeIcon,
  volumeOf,
  type SeekHold,
} from "./logic.ts";

const TICK_MS = 1000;

export class MasshaTransport extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    speakersOpen: { attribute: false },
    _tick: { state: true },
    _seekPreview: { state: true },
    _favoriteKey: { state: true },
  };

  /** The speakers sheet is shown (aria-expanded of the speaker button). Set by the shell. */
  declare speakersOpen: boolean;
  /** Bumped every second while playing (re-renders the position). */
  declare _tick: number;
  /** Seek value while dragging (shown as elapsed time). */
  declare _seekPreview: number | undefined;
  /** mediaKey() of the item favorited from this view. */
  declare _favoriteKey: string | undefined;

  private timer: ReturnType<typeof setInterval> | undefined;
  private seekHold: SeekHold | undefined;
  /** queueKey() of the medium whose shared queue answer the cover and heart use. */
  protected coverKey: string | undefined;

  /** On screen and in a visible document: only then the position timer runs. */
  protected readonly screen = new VisibilityTracker((visible) => {
    // Back in view: show the current position at once.
    if (visible) this._tick += 1;
    this.syncTimer();
  });

  constructor() {
    super();
    this.speakersOpen = false;
    this._tick = 0;
    this._seekPreview = undefined;
    this._favoriteKey = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.screen.observe(this);
    this.syncTimer();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.screen.disconnect();
    this.stopTimer();
  }

  /** True while the one-second position timer runs. */
  get ticking(): boolean {
    return this.timer !== undefined;
  }

  protected stateObj(): HassEntity | undefined {
    return this.playerId ? this.hass?.states[this.playerId] : undefined;
  }

  /* ---------------------------------------------------------------- */
  /* Timer                                                             */
  /* ---------------------------------------------------------------- */

  protected syncTimer(): void {
    const stateObj = this.stateObj();
    const wanted = this.isConnected && this.screen.visible && isProgressRunning(stateObj) && showsProgress(stateObj, mediaDuration(stateObj));
    if (wanted && this.timer === undefined) {
      this.timer = setInterval(() => {
        this._tick += 1;
      }, TICK_MS);
    } else if (!wanted) {
      this.stopTimer();
    }
  }

  private stopTimer(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /* ---------------------------------------------------------------- */
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  /** True when a hass update concerns this view (other players' updates do not). */
  protected hassRelevant(previous: HomeAssistant | undefined, next: HomeAssistant | undefined): boolean {
    return playerHassRelevant(previous, next, this.playerId);
  }

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this.hasUpdated || !changed.has("hass") || changed.size > 1) return true;
    const relevant = this.hassRelevant(changed.get("hass"), this.hass);
    // Keep the timer in step even when nothing is drawn.
    if (!relevant) this.syncTimer();
    return relevant;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("playerId")) {
      this._seekPreview = undefined;
      this.seekHold = undefined;
    }
    if (changed.has("hass") || changed.has("playerId") || changed.has("api")) this.syncCover();
  }

  protected override updated(_changed: PropertyValues<this>): void {
    this.syncTimer();
  }

  /**
   * Cover and heart: the shared queue answer of the current medium, asked once per medium
   * (api.queue, the same request as the queue column). Renders again when it arrives.
   */
  private syncCover(): void {
    const id = this.playerId;
    const key = this.api ? queueKey(id, this.stateObj()) : undefined;
    if (key === this.coverKey) return;
    this.coverKey = key;
    if (key === undefined) return;
    const done = (): void => {
      if (this.coverKey === key) this.requestUpdate();
    };
    void this.api!.queue(id!, key).then(done, done);
  }

  /** Cover of the current medium (queue image of this medium, else entity_picture). */
  protected coverSrc(stateObj: HassEntity | undefined): string | undefined {
    return coverSource(stateObj, this.api?.peekQueue(this.playerId, this.coverKey));
  }

  /** The shared queue answer for the current medium, when there is one. */
  protected currentQueue(): QueueInfo | undefined {
    return this.api?.peekQueue(this.playerId, this.coverKey)?.queue;
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  protected onSeekInput(ev: CustomEvent<SliderChangeDetail>): void {
    ev.stopPropagation();
    this._seekPreview = ev.detail.value;
  }

  protected onSeek(ev: CustomEvent<SliderChangeDetail>): void {
    ev.stopPropagation();
    const value = ev.detail.value;
    this._seekPreview = undefined;
    this.seekHold = {
      playerId: this.playerId,
      value,
      at: Date.now(),
      updatedAt: this.stateObj()?.attributes.media_position_updated_at,
    };
    void this.api?.seek(this.playerId, value);
  }

  protected onVolume(ev: CustomEvent<SliderChangeDetail>): void {
    ev.stopPropagation();
    void this.api?.volumeSet(this.playerId, ev.detail.value / 100);
  }

  /** Slider input events stay inside (the card does not handle them). */
  protected stopEvent(ev: Event): void {
    ev.stopPropagation();
  }

  protected async onFavorite(): Promise<void> {
    const key = mediaKey(this.playerId, this.stateObj());
    const ok = await this.api?.pressFavorite(this.playerId);
    if (ok) {
      this._favoriteKey = key;
      this.ctx?.notify(tc(this.hass, "favorite.added"));
    }
  }

  /** massha-speakers from the button itself, so the shell can return the focus there. */
  protected onSpeakers(ev: Event): void {
    fire<ToggleEventDetail>(ev.currentTarget as HTMLElement, SPEAKERS_EVENT, { open: !this.speakersOpen });
  }

  /* ---------------------------------------------------------------- */
  /* Render helpers                                                    */
  /* ---------------------------------------------------------------- */

  protected readonly formatVolume = (value: number): string => t(this.hass, "volume.value", { value: Math.round(value) });

  /** Elapsed seconds now: a pending seek wins over the reported position. */
  protected position(stateObj: HassEntity, duration: number): number {
    const now = Date.now();
    const held = heldPosition(this.seekHold, this.playerId, stateObj, duration, now);
    if (held !== undefined) return held;
    this.seekHold = undefined;
    return currentPosition(stateObj, now) ?? 0;
  }

  /** Heart: MA favorite button of the player's device; "already a favorite" from the queue. */
  protected renderFavorite(stateObj: HassEntity) {
    const hass = this.hass;
    if (!hasMaQueue(stateObj) || !findFavoriteButton(hass, this.playerId)) return nothing;
    const key = mediaKey(this.playerId, stateObj);
    const fromQueue = this.coverKey === key && this.currentQueue()?.current?.media?.favorite === true;
    const done = fromQueue || this._favoriteKey === key;
    // One element in both states, so the focus stays on it after adding.
    return html`<button
      class="icon-btn fav ${done ? "done" : "secondary"}"
      type="button"
      aria-disabled=${done ? "true" : "false"}
      aria-label=${t(hass, done ? "favorite.done" : "favorite")}
      @click=${done ? undefined : this.onFavorite}
    >
      <ha-icon icon=${done ? "mdi:heart" : "mdi:heart-outline"}></ha-icon>
    </button>`;
  }

  /**
   * Shuffle, previous, play/pause (the filled round main button), next, repeat; `mini`: only
   * play/pause and next (phone mini player).
   */
  protected renderControls(stateObj: HassEntity, { mini = false }: { mini?: boolean } = {}) {
    const hass = this.hass;
    const id = this.playerId;
    const playing = stateObj.state === "playing";
    const shuffle = shuffleOf(stateObj);
    const repeat = repeatOf(stateObj);
    const showShuffle = !mini && shuffle !== undefined && supports(stateObj, NEEDS.shuffle);
    const showRepeat = !mini && repeat !== undefined && supports(stateObj, NEEDS.repeat);
    return html`<div class="controls">
      ${showShuffle
        ? html`<button
            class="icon-btn shuffle ${shuffle ? "active" : "secondary"}"
            type="button"
            aria-label=${t(hass, "shuffle")}
            aria-pressed=${shuffle ? "true" : "false"}
            @click=${() => this.api?.shuffleSet(id, !shuffle)}
          >
            <ha-icon icon=${shuffle ? "mdi:shuffle-variant" : "mdi:shuffle-disabled"}></ha-icon>
          </button>`
        : nothing}
      ${!mini && supports(stateObj, NEEDS.previous)
        ? html`<button class="icon-btn previous" type="button" aria-label=${t(hass, "previous")} @click=${() => this.api?.previous(id)}>
            <ha-icon icon=${ICONS.previous}></ha-icon>
          </button>`
        : nothing}
      ${supports(stateObj, NEEDS.playPause)
        ? html`<button
            class="icon-btn accent main play"
            type="button"
            aria-label=${t(hass, playing ? "pause" : "play")}
            @click=${() => this.api?.playPause(id)}
          >
            <ha-icon icon=${playing ? ICONS.pause : ICONS.play}></ha-icon>
          </button>`
        : nothing}
      ${supports(stateObj, NEEDS.next)
        ? html`<button class="icon-btn next" type="button" aria-label=${t(hass, "next")} @click=${() => this.api?.next(id)}>
            <ha-icon icon=${ICONS.next}></ha-icon>
          </button>`
        : nothing}
      ${showRepeat
        ? html`<button
            class="icon-btn repeat ${repeat !== "off" ? "active" : "secondary"}"
            type="button"
            aria-label=${t(hass, `repeat.${repeat!}`)}
            @click=${() => this.api?.repeatSet(id, nextRepeat(repeat!))}
          >
            <ha-icon icon=${REPEAT_ICONS[repeat!]}></ha-icon>
          </button>`
        : nothing}
    </div>`;
  }

  /**
   * Seek bar with elapsed time and duration (a slider with SEEK, else a plain progress bar).
   * Nothing without a duration or while idle with the last medium.
   */
  protected renderProgress(stateObj: HassEntity) {
    const hass = this.hass;
    const duration = mediaDuration(stateObj);
    if (!showsProgress(stateObj, duration)) return nothing;
    const total = duration!;
    const position = this.position(stateObj, total);
    const whole = Math.floor(position);
    const shown = this._seekPreview ?? whole;
    const valueText = (value: number) => t(hass, "progress", { position: formatTime(value), duration: formatTime(total) });
    const bar = supports(stateObj, NEEDS.seek)
      ? html`<massha-slider
          class="seek"
          .value=${whole}
          .min=${0}
          .max=${Math.floor(total)}
          .step=${1}
          .label=${t(hass, "seek")}
          .formatValue=${formatTime}
          .formatValueText=${valueText}
          .keyStep=${SEEK_KEY_STEP_S}
          steady
          @value-input=${this.onSeekInput}
          @value-change=${this.onSeek}
        ></massha-slider>`
      : html`<div
          class="bar-track"
          role="progressbar"
          aria-label=${t(hass, "seek")}
          aria-valuemin="0"
          aria-valuemax=${Math.floor(total)}
          aria-valuenow=${whole}
          aria-valuetext=${valueText(whole)}
        >
          <div class="bar-fill" style=${styleMap({ width: `${Math.min(100, (position / total) * 100)}%` })}></div>
        </div>`;
    return html`<div class="progress">
      <span class="time elapsed" aria-hidden="true">${formatTime(shown)}</span>
      ${bar}
      <span class="time duration" aria-hidden="true">${formatTime(total)}</span>
    </div>`;
  }

  /** Mute button (state in aria-pressed, the name stays), or nothing without VOLUME_MUTE. */
  protected renderMute(stateObj: HassEntity, cls = ""): TemplateResult | typeof nothing {
    if (!supports(stateObj, NEEDS.volumeMute)) return nothing;
    const muted = isMuted(stateObj);
    return html`<button
      class="icon-btn mute secondary ${cls}"
      type="button"
      aria-label=${t(this.hass, "mute")}
      aria-pressed=${muted ? "true" : "false"}
      @click=${() => this.api?.volumeMute(this.playerId, !muted)}
    >
      <ha-icon icon=${volumeIcon(volumeOf(stateObj), muted)}></ha-icon>
    </button>`;
  }

  /** True when the player reports a volume and can set it. */
  protected canSetVolume(stateObj: HassEntity): boolean {
    return volumeOf(stateObj) !== undefined && supports(stateObj, NEEDS.volumeSet);
  }

  /** Volume slider (volume_set on release), or nothing without VOLUME_SET. */
  protected renderVolumeSlider(stateObj: HassEntity): TemplateResult | typeof nothing {
    if (!this.canSetVolume(stateObj)) return nothing;
    return html`<massha-slider
      class="volume-slider"
      .value=${Math.round(volumeOf(stateObj)! * 100)}
      .min=${0}
      .max=${100}
      .step=${1}
      .label=${t(this.hass, "volume")}
      .formatValue=${this.formatVolume}
      @value-input=${this.stopEvent}
      @value-change=${this.onVolume}
    ></massha-slider>`;
  }

  /**
   * Speaker button: opens the speakers sheet (massha-speakers). `name` shows the speaker's name
   * next to the icon (the accessible name always says it); `chevron` adds the arrow.
   */
  protected renderSpeaker(stateObj: HassEntity | undefined, { name = true, chevron = true }: { name?: boolean; chevron?: boolean } = {}) {
    const hass = this.hass;
    const id = this.playerId;
    const status = playerStatus(stateObj);
    const label = id ? playerName(hass, id) : "";
    const icon = !id || status === "unavailable" ? "mdi:speaker-off" : isGroupPlayer(stateObj) ? ICONS.speakers : ICONS.speaker;
    return html`<button
      class="speaker ${id ? status : "none"} ${name ? "" : "icon-only"}"
      type="button"
      aria-haspopup="dialog"
      aria-expanded=${this.speakersOpen ? "true" : "false"}
      aria-label=${id ? t(hass, "speakers", { name: label }) : t(hass, "speakers.none")}
      @click=${this.onSpeakers}
    >
      <ha-icon class="lead" icon=${icon}></ha-icon>
      ${name ? html`<span class="pname" dir=${id ? "auto" : nothing}>${id ? label : t(hass, "speakers.none")}</span>` : nothing}
      ${chevron ? html`<ha-icon class="chevron" icon="mdi:chevron-up"></ha-icon>` : nothing}
    </button>`;
  }
}
