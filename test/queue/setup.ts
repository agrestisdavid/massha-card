// Shared setup of the queue column tests: mounts <massha-queue> with a recording fake hass that
// plays a given Home Assistant version (hass.services), a real MaApi and a recording context.

import "../helpers/dom.ts";
import { MaApi } from "../../src/api/ma.ts";
import type { RawQueue, RawQueueResponse } from "../../src/api/types.ts";
import { validateConfig } from "../../src/config.ts";
import "../../src/panel/queue.ts";
import type { MasshaQueue } from "../../src/panel/queue.ts";
import type { CardContext, HassEntity, MasshaCardConfig, NotifyLevel, TabId, TabParams } from "../../src/types.ts";
import { settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, type FakeHass, type FakeHassOptions, type ServiceCall } from "../helpers/fixtures.ts";

export const LIVING = "media_player.living_room";
export const FULL = fixture<Record<string, RawQueue>>("ma/queue-full.json");
export const BASIC = fixture<RawQueueResponse>("ma/queue.json");
const SERVICES = fixture<Record<string, unknown>>("hass/services-frontend.json");

/** Home Assistant versions of hass.services: 2026.11 basic, 2026.12 list, 2027.1 list + jump. */
export type HaVersion = "2026.11" | "2026.12" | "2027.1";

export function haError(code: string, message: string, translationKey?: string): Error {
  return Object.assign(new Error(message), { code, ...(translationKey ? { translation_key: translationKey } : {}) });
}

/** Queue of `n` invented items (current at `current`), in the shape of queue-full.json. */
export function longQueue(n: number, current = 3): RawQueue {
  const base = FULL[LIVING]!;
  const items = Array.from({ length: n }, (_, i) => ({ ...base.queue_items![i % base.queue_items!.length]!, queue_item_id: `q-${i}` }));
  return { ...base, items: n, current_index: current, current_item: items[current] ?? null, next_item: items[current + 1] ?? null, queue_items: items };
}

/**
 * get_queue like HA: with `paged` (core PR 191243) queue_items by offset/limit; without it the
 * old schema (fields are rejected). Players without a queue fail with "No active queue".
 */
export function queueResponder(queues: () => Record<string, RawQueue>, paged: boolean) {
  return (call: ServiceCall) => {
    const id = String(call.target?.entity_id);
    const data = call.data ?? {};
    if (!paged && Object.keys(data).length > 0) throw haError("invalid_format", `extra keys not allowed @ data['${Object.keys(data)[0]}']`);
    const queue = queues()[id];
    if (!queue) throw haError("home_assistant_error", "No active queue found");
    const { queue_items: all, ...details } = queue;
    if (!data.limit) return { [id]: details };
    const offset = Number(data.offset ?? 0);
    return { [id]: { ...details, queue_items: (all ?? []).slice(offset, offset + Number(data.limit)) } };
  };
}

export interface CtxRecorder extends CardContext {
  opened: { tab: TabId; params?: TabParams }[];
  notices: { text: string; level?: NotifyLevel }[];
}

export function recordingCtx(): CtxRecorder {
  const ctx: CtxRecorder = {
    opened: [],
    notices: [],
    selectPlayer() {},
    openTab(tab, params) {
      ctx.opened.push({ tab, params });
    },
    notify(text, level) {
      ctx.notices.push({ text, level });
    },
  };
  return ctx;
}

export interface QueueMountOptions extends FakeHassOptions {
  version?: HaVersion;
  playerId?: string | undefined;
  config?: Partial<MasshaCardConfig>;
  /** Queues the responder serves (default: queue-full.json for 2026.12+, queue.json for 2026.11). */
  queues?: Record<string, RawQueue>;
}

export interface MountedQueue {
  el: MasshaQueue;
  readonly hass: FakeHass;
  api: MaApi;
  ctx: CtxRecorder;
  apiNotices: { text: string; level?: NotifyLevel }[];
  /** Mutable queues behind the responder. */
  queues: Record<string, RawQueue>;
  /** Changes one entity and re-renders (new hass object, like HA). */
  patch(entityId: string, state: string | undefined, attributes?: Record<string, unknown>): Promise<void>;
  calls(service?: string): ServiceCall[];
  /** Calls of get_queue: their data. */
  queueCalls(): Record<string, unknown>[];
  root(): ShadowRoot;
}

export async function mountQueue(options: QueueMountOptions = {}): Promise<MountedQueue> {
  const version = options.version ?? "2026.12";
  const paged = version !== "2026.11";
  const queues: Record<string, RawQueue> = structuredClone(options.queues ?? (paged ? FULL : (BASIC as Record<string, RawQueue>)));
  const responses = { "music_assistant.get_queue": queueResponder(() => queues, paged), ...options.responses };
  const calls: ServiceCall[] = [];
  let registry: Pick<FakeHass, "entities" | "devices"> | undefined;
  const make = (states?: Record<string, HassEntity>): FakeHass => {
    const h = fakeHass({ language: "de", ...options, responses, ...(states ? { states } : {}) });
    // Like HA: the registries keep their objects while they do not change.
    registry ??= { entities: h.entities, devices: h.devices };
    Object.assign(h, registry);
    // One call log across hass objects.
    const original = h.callService.bind(h);
    h.callService = (domain, service, data, target, notifyOnError, returnResponse) => {
      calls.push({ domain, service, data, target, notifyOnError, returnResponse });
      return original(domain, service, data, target, notifyOnError, returnResponse);
    };
    h.calls = calls;
    Object.assign(h, { services: SERVICES[version] });
    return h;
  };
  let hass = make();
  const apiNotices: { text: string; level?: NotifyLevel }[] = [];
  const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (text, level) => apiNotices.push({ text, level }) });
  const ctx = recordingCtx();
  const el = document.createElement("massha-queue");
  el.hass = hass;
  el.config = validateConfig({ type: "custom:massha-card", ...options.config });
  el.playerId = "playerId" in options ? options.playerId : LIVING;
  el.api = api;
  el.ctx = ctx;
  document.body.append(el);
  await settle(el);
  const m: MountedQueue = {
    el,
    get hass() {
      return hass;
    },
    api,
    ctx,
    apiNotices,
    queues,
    async patch(entityId, state, attributes = {}) {
      const old = hass.states[entityId]!;
      const updated: HassEntity = { ...old, state: state ?? old.state, attributes: { ...old.attributes, ...attributes } };
      hass = make({ ...hass.states, [entityId]: updated });
      el.hass = hass;
      await settle(el);
    },
    calls(service) {
      return calls.filter((c) => !service || `${c.domain}.${c.service}` === service);
    },
    queueCalls() {
      return calls.filter((c) => c.service === "get_queue").map((c) => c.data ?? {});
    },
    root() {
      return el.shadowRoot!;
    },
  };
  return m;
}

/** Waits for pending API answers and the renders that follow. */
export async function flush(el: MasshaQueue): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await settle(el);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function text(root: ParentNode, selector: string): string {
  return (root.querySelector(selector)?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** data-index of the rendered rows, ascending. */
export function rowIndices(root: ParentNode): number[] {
  return [...root.querySelectorAll<HTMLElement>(".row")].map((r) => Number(r.dataset.index));
}

export function row(root: ParentNode, index: number): HTMLElement {
  const found = root.querySelector<HTMLElement>(`.row[data-index="${index}"]`);
  if (!found) throw new Error(`row ${index} not rendered`);
  return found;
}
