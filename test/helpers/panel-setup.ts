// Mounts panel elements with a recording HA connection, Music Assistant API and card context.

import "./dom.ts";
import { MaApi } from "../../src/api/ma.ts";
import type { RawQueue, RawQueueResponse } from "../../src/api/types.ts";
import { validateConfig } from "../../src/config.ts";
import type { CardContext, HassEntity, MasshaCardConfig, NotifyLevel, TabId, TabParams } from "../../src/types.ts";
import { settle } from "./dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, type FakeHass, type FakeHassOptions, type ServiceCall } from "./fixtures.ts";

/** Reference time for playback positions in the state fixture. */
export const T0 = Date.parse(fixture<Record<string, HassEntity>>("hass/states.json")["media_player.living_room"].last_updated);

export const queueFixture = fixture<RawQueueResponse>("ma/queue.json");

export interface CtxRecorder extends CardContext {
  selected: string[];
  opened: { tab: TabId; params?: TabParams }[];
  notices: { text: string; level?: NotifyLevel }[];
}

export function recordingCtx(): CtxRecorder {
  const ctx: CtxRecorder = {
    selected: [],
    opened: [],
    notices: [],
    selectPlayer(id) {
      ctx.selected.push(id);
    },
    openTab(tab, params) {
      ctx.opened.push({ tab, params });
    },
    notify(text, level) {
      ctx.notices.push({ text, level });
    },
  };
  return ctx;
}

/** get_queue answers from the shared fixture; players without an entry fail like HA does. */
export function queueResponder(queues: Record<string, RawQueue> = queueFixture) {
  return (call: ServiceCall) => {
    const id = String(call.target?.entity_id);
    const queue = queues[id];
    if (!queue) throw new Error("No active queue found");
    return { [id]: queue };
  };
}

export interface Panel extends HTMLElement {
  hass: unknown;
  config: unknown;
  playerId: string | undefined;
  api: unknown;
  ctx: unknown;
  updateComplete: Promise<boolean>;
}

export interface Mounted<E extends Panel> {
  el: E;
  hass: FakeHass;
  ctx: CtxRecorder;
  api: MaApi;
  apiNotices: { text: string; level?: NotifyLevel }[];
  /** Replaces hass (on the element and for the API) and waits for the render. */
  setHass(next: FakeHass): Promise<void>;
  /** Changes one player's state/attributes and re-renders. */
  patch(entityId: string, state: string | undefined, attributes?: Record<string, unknown>): Promise<void>;
  calls(service?: string): ServiceCall[];
}

export interface MountOptions extends FakeHassOptions {
  playerId?: string | undefined;
  config?: Partial<MasshaCardConfig>;
  settleAfter?: boolean;
}

export async function mount<E extends Panel>(tag: string, options: MountOptions = {}): Promise<Mounted<E>> {
  const responses = { "music_assistant.get_queue": queueResponder(), ...options.responses };
  let hass = fakeHass({ language: "de", ...options, responses });
  const apiNotices: { text: string; level?: NotifyLevel }[] = [];
  const api = new MaApi({
    hass: () => hass,
    configEntryId: () => CONFIG_ENTRY_ID,
    notify: (text, level) => apiNotices.push({ text, level }),
  });
  const ctx = recordingCtx();
  const el = document.createElement(tag) as E;
  el.hass = hass;
  el.config = validateConfig({ type: "custom:massha-card", ...options.config });
  el.playerId = "playerId" in options ? options.playerId : "media_player.living_room";
  el.api = api;
  el.ctx = ctx;
  document.body.append(el);
  if (options.settleAfter !== false) await settle(el);
  const m: Mounted<E> = {
    el,
    get hass() {
      return hass;
    },
    ctx,
    api,
    apiNotices,
    async setHass(next) {
      // Keep one call log across hass objects.
      next.calls.unshift(...hass.calls);
      next.wsCalls.unshift(...hass.wsCalls);
      hass = next;
      el.hass = next;
      await settle(el);
    },
    async patch(entityId, state, attributes = {}) {
      const old = hass.states[entityId]!;
      const updated: HassEntity = {
        ...old,
        state: state ?? old.state,
        attributes: { ...old.attributes, ...attributes },
      };
      const next = fakeHass({ language: "de", ...options, responses, states: { ...hass.states, [entityId]: updated } });
      await m.setHass(next);
    },
    calls(service) {
      return hass.calls.filter((c) => !service || `${c.domain}.${c.service}` === service);
    },
  };
  return m;
}

/** Waits for pending promises (API calls) and the next render. */
export async function flush(el: Panel): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
    await el.updateComplete;
  }
}
