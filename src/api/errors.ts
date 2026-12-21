// Classifies Home Assistant errors for localization while preserving the original diagnostic message.

/**
 * Why a call failed:
 * - no_hass:          no connection object (card not set up yet)
 * - no_config_entry:  no MA config entry known (not configured, not derivable)
 * - config_entry:     HA does not know the config entry ("Entry not found")
 * - entry_not_loaded: the MA integration is not loaded / not ready
 * - no_queue:         the player has no active MA queue (e.g. an external source)
 * - not_found:        media or entity not found (browse, search target)
 * - unavailable:      the player is unavailable
 * - invalid:          HA rejected the request data (validation)
 * - unauthorized:     the user may not do this
 * - connection:       the connection to HA was lost
 * - timeout:          HA or MA did not answer in time
 * - unsupported:      the Music Assistant server is too old for what HA offers (HA core
 *                     PR 191243/PR 193471: translation key server_too_old, "Command requires schema …")
 * - unknown:          anything else (the raw message is the best information)
 */
export const ERROR_REASONS = [
  "no_hass",
  "no_config_entry",
  "config_entry",
  "entry_not_loaded",
  "no_queue",
  "not_found",
  "unavailable",
  "invalid",
  "unauthorized",
  "connection",
  "timeout",
  "unsupported",
  "unknown",
] as const;
export type ErrorReason = (typeof ERROR_REASONS)[number];

interface ClassifiedError {
  reason: ErrorReason;
  /** Raw message as HA sent it (for a title or a log). */
  raw: string;
  /** HA's error code (`service_validation_error`, `not_found`, …) when there was one. */
  haCode: string | undefined;
}

/** Message of any thrown value. */
export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") return err.message;
  if (err && typeof err === "object" && "error" in err && typeof err.error === "string") return err.error;
  return String(err);
}

function field(err: unknown, key: string): unknown {
  return err && typeof err === "object" && key in err ? (err as Record<string, unknown>)[key] : undefined;
}

/** home-assistant-js-websocket: ERR_CONNECTION_LOST = 3. */
const CONNECTION_LOST = 3;

/** HA error codes that decide on their own (generic ones like service_validation_error do not). */
const CODES: Readonly<Record<string, ErrorReason>> = {
  [String(CONNECTION_LOST)]: "connection",
  connection_lost: "connection",
  timeout: "timeout",
  unauthorized: "unauthorized",
  invalid_format: "invalid",
  not_found: "not_found",
  media_not_found: "not_found",
};

/** Message patterns (lower case), checked in this order. */
const PATTERNS: readonly [ErrorReason, RegExp][] = [
  ["connection", /connection (lost|closed)|disconnected|not connected/],
  ["timeout", /timed? ?out|timeout/],
  ["unsupported", /server too old|requires? (a )?newer (music assistant )?server|requires schema/],
  ["unauthorized", /unauthori[sz]ed|permission denied|requires? admin/],
  ["entry_not_loaded", /entry (is )?not (yet )?loaded|not (yet )?(loaded|ready)|not_loaded/],
  ["config_entry", /(config )?entry (was )?not found|invalid config entry|config_entry_id/],
  ["no_queue", /no (active )?queue|queue not found/],
  ["unavailable", /\bunavailable\b|not available|is offline/],
  ["not_found", /not found|no such|unknown (media|item|uri)/],
  ["invalid", /invalid|extra keys|required key|expected /],
];

/** Reason of a failed HA call from its error code, translation key and message. */
export function classifyError(err: unknown): ClassifiedError {
  const raw = errorMessage(err);
  const rawCode = typeof err === "number" ? err : field(err, "code");
  const haCode = typeof rawCode === "string" || typeof rawCode === "number" ? String(rawCode) : undefined;
  const byCode = haCode !== undefined && Object.hasOwn(CODES, haCode) ? CODES[haCode] : undefined;
  if (byCode) return { reason: byCode, raw, haCode };
  const key = field(err, "translation_key");
  const text = `${raw} ${typeof key === "string" ? key.replace(/_/g, " ") : ""}`.toLowerCase();
  for (const [reason, pattern] of PATTERNS) {
    if (pattern.test(text)) return { reason, raw, haCode };
  }
  return { reason: "unknown", raw, haCode };
}

/**
 * True when HA rejected the call because the Music Assistant username does not exist (the
 * integration's `invalid_username` error: its translation key, or its message which contains
 * the username). Callers use this only to retry the call without the username, never to show
 * the message or the mapping.
 */
export function isUserNotFoundError(err: unknown): boolean {
  if (field(err, "translation_key") === "invalid_username") return true;
  return /the username .* does not exist on the music assistant server/i.test(errorMessage(err));
}
