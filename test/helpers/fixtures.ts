// Fixture loading and a recording fake `hass` for unit tests.

import { readFileSync } from "node:fs";
import type { HassEntity, HomeAssistant, ServiceTarget } from "../../src/types.ts";

const BASE = new URL("../fixtures/", import.meta.url);

export function fixture<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, BASE), "utf8")) as T;
}

export const CONFIG_ENTRY_ID = fixture<{ config_entry_id: string }>("meta.json").config_entry_id;

export interface ServiceCall {
  domain: string;
  service: string;
  data: Record<string, unknown> | undefined;
  target: ServiceTarget | undefined;
  notifyOnError: boolean | undefined;
  returnResponse: boolean | undefined;
}

export interface FakeHass extends HomeAssistant {
  calls: ServiceCall[];
  wsCalls: { type: string; [key: string]: unknown }[];
}

export interface FakeHassOptions {
  states?: Record<string, HassEntity>;
  language?: string;
  /** The current user (default: a non-admin user without id or name). */
  user?: HomeAssistant["user"];
  /** Response per "domain.service"; a function gets the call. Throwing rejects. */
  responses?: Record<string, unknown | ((call: ServiceCall) => unknown)>;
  ws?: (msg: { type: string; [key: string]: unknown }) => unknown;
}

/** hass built from the anonymized fixtures, recording every call. */
export function fakeHass(options: FakeHassOptions = {}): FakeHass {
  const calls: ServiceCall[] = [];
  const wsCalls: { type: string; [key: string]: unknown }[] = [];
  const language = options.language ?? "en";
  const hass: FakeHass = {
    states: options.states ?? fixture("hass/states.json"),
    entities: fixture("hass/entities.json"),
    devices: fixture("hass/devices.json"),
    locale: { language },
    language,
    themes: { darkMode: false },
    user: options.user ?? { is_admin: false },
    calls,
    wsCalls,
    async callService(domain, service, data, target, notifyOnError, returnResponse) {
      const call: ServiceCall = { domain, service, data, target, notifyOnError, returnResponse };
      calls.push(call);
      const handler = options.responses?.[`${domain}.${service}`];
      const response = typeof handler === "function" ? await (handler as (c: ServiceCall) => unknown)(call) : handler;
      return returnResponse ? { context: { id: "test" }, response } : { context: { id: "test" } };
    },
    async callWS<T>(msg: { type: string; [key: string]: unknown }): Promise<T> {
      wsCalls.push(msg);
      if (!options.ws) throw new Error(`unexpected WS ${msg.type}`);
      return (await options.ws(msg)) as T;
    },
  };
  return hass;
}

/** Copy of `states` with one entity changed. */
export function withState(
  states: Record<string, HassEntity>,
  entityId: string,
  state: string,
  attributes: Record<string, unknown> = {},
): Record<string, HassEntity> {
  const old = states[entityId]!;
  return { ...states, [entityId]: { ...old, state, attributes: { ...old.attributes, ...attributes } } };
}
