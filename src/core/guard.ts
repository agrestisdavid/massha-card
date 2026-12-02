// Check at trigger time: before every service call the card reads the *current*
// state of the target entity. It must exist, must not be unavailable/unknown and must
// support the needed feature bits. Otherwise no service is called and a hint is shown.

import type { HassEntity, HomeAssistant } from "../types.ts";
import { supports, type FeatureNeed } from "./features.ts";

export type GuardReason = "no_hass" | "missing" | "unavailable" | "unsupported";

type GuardResult =
  | { ok: true; stateObj: HassEntity }
  | { ok: false; reason: GuardReason };

export interface GuardOptions {
  /**
   * Accept the state `unknown`. Buttons are `unknown` until pressed once, so
   * checks on `button.*` entities set this.
   */
  allowUnknown?: boolean;
}

/** States in which an entity cannot be controlled. */
export function isUnavailableState(state: string | undefined, allowUnknown = false): boolean {
  if (state === undefined || state === "unavailable") return true;
  return state === "unknown" && !allowUnknown;
}

/** Pure check against the given (current) hass object. */
export function canRun(
  hass: HomeAssistant | undefined,
  entityId: string | undefined,
  needs: FeatureNeed = 0,
  options: GuardOptions = {},
): GuardResult {
  if (!hass) return { ok: false, reason: "no_hass" };
  const stateObj = entityId ? hass.states[entityId] : undefined;
  if (!stateObj) return { ok: false, reason: "missing" };
  if (isUnavailableState(stateObj.state, options.allowUnknown)) {
    return { ok: false, reason: "unavailable" };
  }
  if (!supports(stateObj, needs)) return { ok: false, reason: "unsupported" };
  return { ok: true, stateObj };
}

type RunResult<T> = { ok: true; value: T } | { ok: false; reason: GuardReason };

/**
 * Run `action` only when {@link canRun} passes. On rejection `action` is not called and
 * `onReject(reason, entityId)` reports it (usually by showing a hint).
 */
export async function run<T>(
  hass: HomeAssistant | undefined,
  entityId: string | undefined,
  needs: FeatureNeed,
  action: (stateObj: HassEntity) => Promise<T>,
  onReject?: (reason: GuardReason, entityId: string | undefined) => void,
  options: GuardOptions = {},
): Promise<RunResult<T>> {
  const check = canRun(hass, entityId, needs, options);
  if (!check.ok) {
    onReject?.(check.reason, entityId);
    return check;
  }
  return { ok: true, value: await action(check.stateObj) };
}
