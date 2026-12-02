// Speaker selection, volume, grouping and playback transfer controls.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { ICONS } from "../components/icons.ts";
import { MasshaPanel } from "../components/panel.ts";
import "../components/slider.ts";
import type { SliderChangeDetail } from "../components/slider.ts";
import { placeholderStyles, visuallyHidden } from "../components/styles.ts";
import { MediaPlayerFeature as F } from "../core/features.ts";
import { canRun } from "../core/guard.ts";
import { getPlayers, playerName } from "../core/players.ts";
import { t as tc } from "../i18n/common.ts";
import { t } from "../i18n/speakers.ts";
import type { HomeAssistant } from "../types.ts";
import {
  activeQueueOf,
  shownEntityIds,
  speakersChanged,
  speakerView,
  statusOf,
  syncGroupOf,
  type SpeakerView,
  type SyncGroup,
} from "./speakers/model.ts";
import { speakersStyles } from "./speakers/styles.ts";

const TAG = "massha-speakers";

export const SPEAKER_ICONS = {
  join: "mdi:link-variant-plus",
  joined: "mdi:link-variant",
  transfer: "mdi:swap-horizontal",
  power: "mdi:power",
  volume: "mdi:volume-high",
  muted: "mdi:volume-off",
  group: "mdi:speaker-multiple",
  noGroup: "mdi:link-variant-off",
} as const;

/** What the rows need to know about the selected player. */
interface Selection {
  id: string | undefined;
  group: SyncGroup | undefined;
  /** Grouping offered: the selected player is available and supports GROUPING. */
  canGroup: boolean;
  /** Transfer offered: the selected player has an active MA queue. */
  canTransfer: boolean;
}

export class MasshaSpeakers extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    _busy: { state: true },
  };

  /** Running actions (`<action>:<entity_id>`); their buttons are aria-disabled meanwhile. */
  declare _busy: ReadonlySet<string>;

  private renderedHass: HomeAssistant | undefined;
  private renderedIds: string[] = [];

  constructor() {
    super();
    this._busy = new Set();
  }

  /** Players shown, in the configured order (else sorted by name). */
  players(): string[] {
    return getPlayers(this.hass, this.config?.players);
  }

  /** The newest hass object (the card's), for decisions at trigger time. */
  private currentHass(): HomeAssistant | undefined {
    return this.api?.host.hass() ?? this.hass;
  }

  /* -------------------------------------------------------------- */
  /* Update cycle                                                    */
  /* -------------------------------------------------------------- */

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.size === 1 && changed.has("hass") && this.renderedHass) {
      return speakersChanged(this.renderedHass, this.hass, this.renderedIds);
    }
    return true;
  }

  protected override willUpdate(): void {
    this.renderedHass = this.hass;
    this.renderedIds = shownEntityIds(this.hass, this.players());
  }

  /* -------------------------------------------------------------- */
  /* Actions                                                         */
  /* -------------------------------------------------------------- */

  private async busy(key: string, action: () => Promise<boolean>): Promise<boolean> {
    if (this._busy.has(key)) return false;
    this._busy = new Set(this._busy).add(key);
    try {
      return await action();
    } finally {
      const next = new Set(this._busy);
      next.delete(key);
      this._busy = next;
    }
  }

  /** aria-disabled while the action runs (the button keeps the focus). */
  private busyAttr(key: string): "true" | typeof nothing {
    return this._busy.has(key) ? "true" : nothing;
  }

  /** Tap on a row: make the player the selected one. */
  selectPlayer(id: string): void {
    if (!this.ctx || id === this.playerId) return;
    if (statusOf(this.currentHass()?.states[id]?.state) === "unavailable") return;
    this.ctx.selectPlayer(id);
  }

  async setVolume(id: string, percent: number): Promise<boolean> {
    if (!this.api) return false;
    return this.api.volumeSet(id, percent / 100);
  }

  async toggleMute(id: string): Promise<boolean> {
    const api = this.api;
    if (!api) return false;
    const muted = this.currentHass()?.states[id]?.attributes.is_volume_muted === true;
    return this.busy(`mute:${id}`, () => api.volumeMute(id, !muted));
  }

  async togglePower(id: string): Promise<boolean> {
    const api = this.api;
    if (!api) return false;
    const off = this.currentHass()?.states[id]?.state === "off";
    return this.busy(`power:${id}`, () => (off ? api.turnOn(id) : api.turnOff(id)));
  }

  /**
   * "Play along": adds `other` to the sync group of the selected player, or removes it when it
   * is already a member (per `group_members` of the selected player).
   * - join goes to the group leader (the selected player unless it follows another one),
   * - when `other` is the leader of the selected player's group, the selected player leaves.
   */
  async toggleJoin(other: string): Promise<boolean> {
    const api = this.api;
    const selected = this.playerId;
    if (!api || !selected || other === selected) return false;
    return this.busy(`join:${other}`, async () => {
      const hass = this.currentHass();
      const group = syncGroupOf(hass, selected) ?? { leader: selected, partners: [] };
      if (group.partners.includes(other)) {
        const target = other === group.leader && selected !== group.leader ? selected : other;
        return api.unjoin(target);
      }
      // The guard of join() checks the leader; the new member must be able to group, too.
      const check = canRun(hass, other, F.GROUPING);
      if (!check.ok) {
        this.ctx?.notify(api.rejectText(check.reason, other), "warning");
        return false;
      }
      return api.join(group.leader, [other]);
    });
  }

  /** "Transfer here": moves the selected player's queue to `target` and selects it. */
  async transferTo(target: string): Promise<boolean> {
    const api = this.api;
    const source = this.playerId;
    if (!api || !source || target === source) return false;
    // The target becomes the selected row, which has no transfer button: its row button takes
    // the focus.
    const button = this.shadowRoot?.activeElement;
    const hadFocus = button instanceof HTMLElement && button.classList.contains("transfer");
    return this.busy(`transfer:${target}`, async () => {
      const hass = this.currentHass();
      if (!activeQueueOf(hass?.states[source])) {
        this.ctx?.notify(tc(hass, "guard.unsupported", { name: playerName(hass, source) }), "warning");
        return false;
      }
      const ok = await api.transferQueue(target, source, true);
      if (ok) {
        this.ctx?.selectPlayer(target);
        this.ctx?.notify(t(this.currentHass(), "transfer.done", { name: playerName(this.currentHass(), target) }));
        if (hadFocus) this.focusRowAfterUpdate(target);
      }
      return ok;
    });
  }

  /** Focuses the row button of `id` (it stays when the row becomes the selected one). */
  private focusRowAfterUpdate(id: string): void {
    const row = [...this.renderRoot.querySelectorAll<HTMLElement>("li.row")].find((r) => r.dataset.entity === id);
    row?.querySelector<HTMLElement>(".select")?.focus();
  }

  /* -------------------------------------------------------------- */
  /* Rendering                                                       */
  /* -------------------------------------------------------------- */

  private readonly formatPercent = (value: number): string =>
    t(this.hass, "volume.value", { value: Math.round(value) });

  private selection(hass: HomeAssistant): Selection {
    const id = this.playerId;
    if (!id || !hass.states[id]) return { id, group: undefined, canGroup: false, canTransfer: false };
    const selected = speakerView(hass, id);
    return {
      id,
      group: syncGroupOf(hass, id),
      canGroup: selected.canGroup,
      canTransfer: selected.available && selected.activeQueue !== undefined,
    };
  }

  private statusText(view: SpeakerView): string {
    const status = t(this.hass, `status.${view.status}`);
    return view.nowPlaying ? `${status} · ${view.nowPlaying}` : status;
  }

  private renderNotes(view: SpeakerView, selected: boolean, sel: Selection) {
    const hass = this.hass;
    const notes: TemplateResult[] = [];
    if (view.group && view.memberNames.length > 0) {
      notes.push(
        html`<span class="note members"
          ><ha-icon icon=${SPEAKER_ICONS.group}></ha-icon
          ><span>${t(hass, "group.members", { names: view.memberNames.join(", ") })}</span></span
        >`,
      );
    }
    if (selected && view.available) {
      const partners = sel.group?.partners ?? [];
      if (!view.canGroup) {
        notes.push(
          html`<span class="note sync-unsupported"
            ><ha-icon icon=${SPEAKER_ICONS.noGroup}></ha-icon
            ><span>${t(hass, "sync.unsupported", { name: view.name })}</span></span
          >`,
        );
      } else if (partners.length > 0) {
        const names = partners.map((id) => playerName(hass, id)).join(", ");
        notes.push(
          html`<span class="note sync"
            ><ha-icon icon=${SPEAKER_ICONS.joined}></ha-icon><span>${t(hass, "sync.with", { names })}</span></span
          >`,
        );
      }
    }
    return notes;
  }

  private renderActions(view: SpeakerView, selected: boolean, sel: Selection) {
    const hass = this.hass;
    const name = view.name;
    const buttons = [];
    if (!selected && view.available && sel.canGroup) {
      const joined = sel.group?.partners.includes(view.id) ?? false;
      if (joined || view.canGroup) {
        buttons.push(html`<button
          class="act labeled join"
          type="button"
          aria-pressed=${joined ? "true" : "false"}
          aria-label=${t(hass, "join.label", { name })}
          aria-disabled=${this.busyAttr(`join:${view.id}`)}
          @click=${() => void this.toggleJoin(view.id)}
        >
          <ha-icon icon=${joined ? SPEAKER_ICONS.joined : SPEAKER_ICONS.join}></ha-icon
          ><span class="label" aria-hidden="true">${t(hass, "join")}</span>
        </button>`);
      }
    }
    if (!selected && view.available && view.ma && sel.canTransfer) {
      buttons.push(html`<button
        class="act labeled transfer"
        type="button"
        aria-label=${t(hass, "transfer.label", { name })}
        aria-disabled=${this.busyAttr(`transfer:${view.id}`)}
        @click=${() => void this.transferTo(view.id)}
      >
        <ha-icon icon=${SPEAKER_ICONS.transfer}></ha-icon
        ><span class="label" aria-hidden="true">${t(hass, "transfer")}</span>
      </button>`);
    }
    if (view.canTurnOn || view.canTurnOff) {
      const label = t(hass, view.canTurnOn ? "power.on" : "power.off", { name });
      buttons.push(html`<button
        class="act power"
        type="button"
        aria-label=${label}
        aria-disabled=${this.busyAttr(`power:${view.id}`)}
        @click=${() => void this.togglePower(view.id)}
      >
        <ha-icon icon=${SPEAKER_ICONS.power}></ha-icon>
      </button>`);
    }
    return buttons.length > 0 ? html`<div class="actions">${buttons}</div>` : nothing;
  }

  private renderVolume(view: SpeakerView) {
    // A row only for a known level (or a known mute state); a lone, stateless mute looks broken.
    if (view.volume === undefined && !(view.canMute && view.muteKnown)) return nothing;
    const hass = this.hass;
    const name = view.name;
    return html`<div class="volume">
      ${view.canMute
        ? html`<button
            class="act mute"
            type="button"
            aria-label=${t(hass, "mute", { name })}
            aria-pressed=${view.muted ? "true" : "false"}
            aria-disabled=${this.busyAttr(`mute:${view.id}`)}
            @click=${() => void this.toggleMute(view.id)}
          >
            <ha-icon icon=${view.muted ? SPEAKER_ICONS.muted : SPEAKER_ICONS.volume}></ha-icon>
          </button>`
        : html`<span class="spacer"></span>`}
      ${view.volume !== undefined
        ? html`<massha-slider
              .value=${Math.round(view.volume * 100)}
              .min=${0}
              .max=${100}
              .step=${1}
              .label=${t(hass, "volume", { name })}
              .formatValue=${this.formatPercent}
              @value-change=${(ev: CustomEvent<SliderChangeDetail>) => void this.setVolume(view.id, ev.detail.value)}
            ></massha-slider>
            <span class="value" aria-hidden="true">${this.formatPercent(view.volume * 100)}</span>`
        : nothing}
    </div>`;
  }

  private renderRow(hass: HomeAssistant, id: string, sel: Selection) {
    const view = speakerView(hass, id);
    const selected = id === sel.id;
    const classes = ["row", selected ? "selected" : "", view.available ? "" : "unavailable", view.group ? "group" : ""]
      .filter(Boolean)
      .join(" ");
    // The row button is named by the player; badge, status and notes describe it.
    const key = id.replace(/[^\w-]/g, "_");
    const notes = this.renderNotes(view, selected, sel);
    const describedBy = [view.group ? `bd-${key}` : "", `st-${key}`, notes.length > 0 ? `nt-${key}` : ""]
      .filter(Boolean)
      .join(" ");
    return html`<li class=${classes} data-entity=${id}>
      <button
        class="select"
        type="button"
        aria-pressed=${selected ? "true" : "false"}
        aria-label=${t(hass, "select", { name: view.name })}
        aria-describedby=${describedBy}
        ?disabled=${!view.available}
        @click=${() => this.selectPlayer(id)}
      >
        <span class="icon"><ha-icon icon=${view.icon}></ha-icon></span>
        <span class="text">
          <span class="name-line">
            <span class="name">${view.name}</span>
            ${view.group ? html`<span class="badge" id="bd-${key}">${t(hass, "group.badge")}</span>` : nothing}
          </span>
          <span class="status" id="st-${key}">${this.statusText(view)}</span>
          ${notes.length > 0 ? html`<span class="notes" id="nt-${key}">${notes}</span>` : nothing}
        </span>
      </button>
      ${view.available ? this.renderActions(view, selected, sel) : nothing}
      ${view.available ? this.renderVolume(view) : nothing}
    </li>`;
  }

  protected override render() {
    const hass = this.hass;
    if (!hass) {
      return html`<div class="placeholder" role="status">
        <ha-icon icon=${ICONS.speakers}></ha-icon>
        <div class="text">${t(undefined, "loading")}</div>
      </div>`;
    }
    const players = this.players();
    if (players.length === 0) {
      return html`<div class="placeholder">
        <ha-icon icon=${ICONS.speakers}></ha-icon>
        <div class="title">${tc(hass, "label.no_players")}</div>
        <div class="text">${t(hass, "empty.text")}</div>
      </div>`;
    }
    const sel = this.selection(hass);
    // Every view starts with a heading of level 2 (hidden here).
    return html`<h2 class="visually-hidden">${tc(hass, "tab.speakers")}</h2>
      <ul class="list" aria-label=${t(hass, "list.label")}>
        ${repeat(players, (id) => id, (id) => this.renderRow(hass, id, sel))}
      </ul>`;
  }

  static override styles = [placeholderStyles, visuallyHidden, speakersStyles];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaSpeakers);

declare global {
  interface HTMLElementTagNameMap {
    "massha-speakers": MasshaSpeakers;
  }
}
