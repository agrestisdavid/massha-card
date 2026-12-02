// Mounts the visual editor like HA: immutable configuration, round-tripped config-changed events.

import { $, settle } from "../helpers/dom.ts";
import "../../src/editor/editor.ts";
import { fakeHass } from "../helpers/fixtures.ts";
import { defineFakeHaForm, type FakeHaForm } from "./fake-ha-form.ts";

type Config = Record<string, unknown>;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Mounts the editor the way Home Assistant does: hass first, then setConfig, then attach. */
export async function mount(config: Config, language = "de") {
  defineFakeHaForm();
  const hass = fakeHass({ language });
  const el = document.createElement("massha-card-editor");
  el.hass = hass;
  el.setConfig(deepFreeze(structuredClone(config)));
  const events: Config[] = [];
  el.addEventListener("config-changed", (ev) => {
    const config = (ev as CustomEvent<{ config: Config }>).detail.config;
    events.push(config);
    // Home Assistant freezes the config and hands it back through setConfig().
    el.setConfig(deepFreeze(structuredClone(config)));
  });
  document.body.append(el);
  await settle(el);
  const form = () => $<FakeHaForm>(el, "ha-form");
  return { el, hass, events, form };
}
